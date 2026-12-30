import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useQueries } from '@tanstack/react-query';
import {
  DEFAULT_INVOLVEMENT_LEVEL,
  combinationLine,
  modeKind,
  type ChatSettings,
  type ProviderId,
  type ProviderSetup,
  type Run,
} from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../../api/client.ts';
import { useCustomAgents } from '../../api/custom-agents.ts';
import { NotReviewedTag } from '../../providers/NotReviewedTag.tsx';
import { AgentIcon, savedAgentIcon } from '../../providers/agents/AgentIcon.tsx';
import { ProviderMark } from '../../brand/ProviderMark.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { BoltIcon, ChevronIcon } from '../../ui/icons.tsx';
import { reveal } from '../../ui/transitions.tsx';
import { usePopover } from '../../ui/use-popover.ts';
import { EffortMeter } from './EffortMeter.tsx';
import { EffortOptions } from './EffortOptions.tsx';
import { FastToggle } from './FastToggle.tsx';
import { ModelList } from './ModelList.tsx';
import { ConfigOptions } from './ConfigOptions.tsx';
import { ModeOptions } from './ModeOptions.tsx';
import { PickerNav, type PickerRow, type PickerSection } from './PickerNav.tsx';
import { ProviderSwitch } from './ProviderSwitch.tsx';
import { ExitingInert } from './ExitingInert.tsx';
import {
  agentCapabilities,
  agentKey,
  choiceKey,
  chosenAgent,
  customAgentName,
  pickerAgents,
} from './custom-agent-picker.ts';
import {
  currentModel,
  effortFallback,
  FAST_LABEL,
  offersFast,
  selectableEfforts,
  unusableChoice,
} from './model-options.ts';
import { useChatSettingsUpdate, type PickerRequest } from './use-picker-command.ts';
import { permissionState } from './mode-summary.ts';
import { pickedModelName, unlistedPinName } from './shown-model.ts';
import { NeverAskMark } from './NeverAskMark.tsx';
import { PermissionChip } from './PermissionChip.tsx';
import './model-picker.css';
import { FreezeWhileHidden } from '../../ui/FreezeWhileHidden.tsx';

const SECTIONS: PickerSection[] = ['model', 'effort', 'permission', 'options'];

interface FocusRequest {
  count: number;
  from: 'model' | 'chip';
}

function nextFocus(previous: FocusRequest | null, from: FocusRequest['from']): FocusRequest {
  return { count: (previous?.count ?? 0) + 1, from };
}

interface ModelPickerProps {
  openRequest: PickerRequest | null;
  conversationId: string;
  settings: ChatSettings;
  providers: ProviderSetup[];
  runs: readonly Run[];
  hasRepos: boolean;
  chipSlot: HTMLElement | null;
}

export function ModelPicker({
  openRequest,
  conversationId,
  settings,
  providers,
  runs,
  hasRepos,
  chipSlot,
}: ModelPickerProps) {
  const chipRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, toggle, anchorRef, panelRef, returnFocusRef } = usePopover<
    HTMLDivElement,
    HTMLDivElement
  >(chipRef);
  const modelButtonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const listId = useId();
  const [section, setSection] = useState<PickerSection>('model');
  const [handledRequest, setHandledRequest] = useState(openRequest?.id ?? null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);

  useEffect(() => {
    if (focusRequest === null) return;
    const trigger = focusRequest.from === 'chip' ? chipRef : modelButtonRef;
    returnFocusRef.current = trigger.current;
    const frame = requestAnimationFrame(() =>
      panelRef.current
        ?.querySelector<HTMLElement>('[role="tab"][data-section][aria-selected="true"]')
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, panelRef, returnFocusRef]);
  const [direction, setDirection] = useState(1);
  const provider = settings.provider;
  const api = useApi();

  const capabilityQueries = useQueries({
    queries: providers.map((entry) => ({
      ...capabilitiesQuery(entry.id, api),
      staleTime: CAPABILITIES_STALE_MS,
      enabled: entry.id === provider || open,
    })),
  });
  const queryFor = (id: ProviderId) =>
    capabilityQueries[providers.findIndex((entry) => entry.id === id)];
  const capabilitiesFor = (id: ProviderId) => queryFor(id)?.data;

  const update = useChatSettingsUpdate(conversationId);
  const { agents } = useCustomAgents();

  if (!provider) return null;
  const custom = provider === 'acp';
  const customAgent = chosenAgent(settings, agents);
  const switchAgents = pickerAgents(providers, agents, settings);
  const activeKey = choiceKey(settings);
  const setup = providers.find((entry) => entry.id === provider);
  const agentName = custom ? customAgentName(customAgent) : (setup?.name ?? provider);
  const capabilities = custom
    ? customAgent && agentCapabilities(customAgent)
    : capabilitiesFor(provider);
  const loading = custom ? false : (queryFor(provider)?.isFetching ?? false);
  const modes = capabilities?.modes ?? [];
  const model = currentModel(settings, capabilities);
  const efforts = selectableEfforts(capabilities, model?.id ?? settings.model);
  const level = settings.level ?? DEFAULT_INVOLVEMENT_LEVEL;
  const permission = permissionState(settings, capabilities);
  const permissionHint = combinationLine({
    provider,
    mode: permission.mode,
    kind: modeKind(capabilities?.modes ?? [], permission.mode),
    level,
    hasRepos,
  });
  const configOptions = capabilities?.options ?? [];
  const unusable = unusableChoice(settings.model, capabilities) !== null;
  const listedLabel = model
    ? pickedModelName(model, settings, capabilities ?? undefined, runs)
    : `${agentName} default`;
  const pinnedLabel = unlistedPinName(settings, capabilities, runs) ?? listedLabel;
  const modelName = unusable ? `${pinnedLabel} (unavailable)` : pinnedLabel;

  const effort = efforts.find((option) => option.id === settings.effort);
  const fastOffered = offersFast(capabilities, settings.model);
  const fastOn = fastOffered && settings.fast === true;
  const usedWith = [effort ? `${effort.label} effort` : null, fastOn ? FAST_LABEL : null].filter(
    (part) => part !== null,
  );
  const fastToggle = fastOffered && (
    <FastToggle checked={fastOn} onChange={(fast) => update.mutate({ fast })} />
  );

  if (openRequest && openRequest.id !== handledRequest) {
    setHandledRequest(openRequest.id);
    setSection(openRequest.section);
    setOpen(true);
    setFocusRequest(nextFocus(focusRequest, 'model'));
  }

  const openPermissions = () => {
    returnFocusRef.current = chipRef.current;
    if (open && section === 'permission') {
      setOpen(false);
      return;
    }
    setDirection(1);
    setSection('permission');
    setOpen(true);
    setFocusRequest(nextFocus(focusRequest, 'chip'));
  };
  const allRows: PickerRow[] = [
    {
      id: 'model',
      label: 'Model',
      value: modelName,
      disabled: false,
    },
    {
      id: 'effort',
      label: 'Effort',
      value: (
        <>
          <EffortMeter efforts={efforts} effort={settings.effort} />
          {effort?.label ?? 'Default'}
        </>
      ),
      disabled: efforts.length === 0,
    },
    {
      id: 'permission',
      label: 'Permissions',
      value: permission.label,
      disabled: !setup && !custom,
    },
    ...(configOptions.length > 0
      ? [
          {
            id: 'options' as const,
            label: 'Options',
            value: countLabel(configOptions.length, 'option'),
            disabled: false,
          },
        ]
      : []),
  ];
  const rows = custom
    ? allRows.filter(
        (row) =>
          (row.id !== 'effort' || efforts.length > 0) &&
          (row.id !== 'permission' || modes.length > 0),
      )
    : allRows;
  const activeSection = rows.some((row) => row.id === section) ? section : 'model';

  const selectSection = (next: PickerSection) => {
    setDirection(SECTIONS.indexOf(next) >= SECTIONS.indexOf(activeSection) ? 1 : -1);
    setSection(next);
  };

  return (
    <div className="mpicker">
      <div ref={anchorRef} className="mtriggers">
        <button
          ref={modelButtonRef}
          type="button"
          className="mbtn"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Model and effort: ${modelName}`}
          aria-description={usedWith.length > 0 ? usedWith.join(', ') : undefined}
          onClick={() => {
            returnFocusRef.current = modelButtonRef.current;
            setSection('model');
            toggle();
          }}
        >
          {customAgent ? (
            <AgentIcon name={customAgent.name} src={savedAgentIcon(customAgent)} size={20} />
          ) : (
            <ProviderMark providerId={provider} size={18} />
          )}
          <span className="mname">{modelName}</span>
          {effort && <span className="meffort">· {effort.label}</span>}
          {fastOn && (
            <span className="meffort mfast-on">
              <BoltIcon />
              {FAST_LABEL}
            </span>
          )}
          <ChevronIcon />
        </button>
      </div>
      {(setup || custom) &&
        chipSlot &&
        createPortal(
          <>
            {(!custom || modes.length > 0) && (
              <PermissionChip
                ref={chipRef}
                state={permission}
                hint={permissionHint}
                expanded={open}
                panelId={panelId}
                onClick={openPermissions}
              />
            )}
            <NeverAskMark />
            {custom && <NotReviewedTag />}
          </>,
          chipSlot,
        )}
      <div
        ref={panelRef}
        id={panelId}
        className={open ? 'mpop picker open' : 'mpop picker'}
        role="dialog"
        aria-label="Model, effort, and permissions"
      >
        <FreezeWhileHidden hidden={!open}>
          <LayoutGroup id={panelId}>
            <div className="picker-top">
              <span className="picker-title">
                {agentName}
                <small>{update.isPending ? 'Switching…' : 'Used in this chat'}</small>
              </span>
              {switchAgents.length > 1 && (
                <ProviderSwitch
                  providers={switchAgents}
                  active={provider}
                  activeAgentId={settings.acpAgentId ?? null}
                  onSelect={(id, acpAgentId) => {
                    const key = agentKey({ id, ...(acpAgentId ? { acpAgentId } : {}) });
                    if (key === activeKey) return;
                    const position = (wanted: string | null) =>
                      switchAgents.findIndex((entry) => agentKey(entry) === wanted);
                    setDirection(position(key) > position(activeKey) ? 1 : -1);
                    update.mutate(acpAgentId ? { provider: id, acpAgentId } : { provider: id });
                  }}
                />
              )}
            </div>
            <div className="picker-body">
              <PickerNav
                rows={rows}
                active={activeSection}
                panelId={listId}
                onSelect={selectSection}
              />
              <div className="picker-pane" id={listId} role="tabpanel">
                <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                  <motion.div
                    key={`${activeKey}:${activeSection}`}
                    custom={direction}
                    initial={{ opacity: 0, y: 14 * direction }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 * direction }}
                    transition={reveal}
                  >
                    <ExitingInert>
                      {activeSection === 'model' && (setup || custom) && (
                        <>
                          <ModelList
                            agentName={agentName}
                            capabilities={capabilities}
                            loading={loading}
                            selected={model?.id ?? null}
                            onSelect={(next) => update.mutate({ model: next })}
                          />
                          {fastToggle}
                        </>
                      )}
                      {activeSection === 'effort' && (
                        <>
                          <EffortOptions
                            efforts={efforts}
                            selected={settings.effort}
                            fallback={effortFallback(
                              settings.savedEffort ?? settings.effort,
                              capabilities,
                              settings.model,
                            )}
                            onSelect={(next) => update.mutate({ effort: next })}
                          />
                          {fastToggle}
                        </>
                      )}
                      {activeSection === 'permission' && (setup || custom) && (
                        <ModeOptions
                          provider={provider}
                          modes={modes}
                          defaultMode={capabilities?.defaultMode ?? null}
                          selected={settings.agentMode}
                          level={level}
                          hasRepos={hasRepos}
                          loading={loading}
                          onMode={(next) => update.mutate({ agentMode: next })}
                        />
                      )}
                      {activeSection === 'options' && (
                        <ConfigOptions
                          options={configOptions}
                          values={settings.options}
                          onChange={(id, value) => update.mutate({ options: { [id]: value } })}
                        />
                      )}
                    </ExitingInert>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </LayoutGroup>
        </FreezeWhileHidden>
        {update.isError && <p className="mpop-error">{update.error.message}</p>}
        <div className="picker-foot">Applies to this chat. New chats start with your defaults.</div>
      </div>
    </div>
  );
}
