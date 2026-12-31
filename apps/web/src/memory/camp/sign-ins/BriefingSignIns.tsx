import '../../../settings/project-preview.css';
import './briefing-sign-ins.css';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SIGN_INS_NEED_APP, type SavedSignIn } from '@spark-outpost/contracts';
import { createSignInsApi, signInKeys } from '../../../api/sign-ins.ts';
import { usePlaceApi } from '../../../places/PlaceScope.tsx';
import { desktopBrowser } from '../../../desktop/desktop-bridge.ts';
import { DocLink } from '../../../ui/DocLink.tsx';
import { SignInForm, type SignInCamp } from './SignInForm.tsx';
import { signInSentence, withSite } from './sign-in-draft.ts';

const NONE =
  'None yet. Add a test account and agents can get past a sign-in page in the Browser pane. Spark types it in; agents never see it.';

type Editing = string | 'new' | null;

const sentenceId = (id: string) => `camp-sign-in-${id}`;

function AddThisSite({ camp, signIn }: { camp: SignInCamp; signIn: SavedSignIn }) {
  const queryClient = useQueryClient();
  const signInsApi = usePlaceApi(createSignInsApi);
  const add = useMutation({
    mutationFn: (site: string) => signInsApi.update(camp.id, signIn.id, withSite(signIn, site)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: signInKeys.project(camp.id) }),
  });
  const site = signIn.refusedSite;
  if (site === null)
    return add.isSuccess ? (
      <p className="signin-refused" role="status">
        <span>
          Approved <code>{add.variables}</code> for {signIn.label}. Return to your chat and ask the
          agent to retry this saved sign-in. Spark will ask before filling it on the changed site
          list.
        </span>
      </p>
    ) : null;
  return (
    <p className="signin-refused" role="status">
      <span>
        An agent’s tab ended on <code>{site}</code>, so Spark typed nothing. Add it only if this is
        where the app sends you to sign in. You can then ask the agent to retry this saved sign-in
        without entering the password again.
      </span>
      <button
        type="button"
        className="btn line sm"
        disabled={add.isPending}
        aria-label={`Add this site, ${site}, to ${signIn.label}`}
        onClick={() => add.mutate(site)}
      >
        Add this site
      </button>
      {add.error && <span role="alert">{add.error.message}</span>}
    </p>
  );
}

interface SentenceProps {
  signIn: SavedSignIn;
  open: boolean;
  onToggle: () => void;
}

function Sentence({ signIn, open, onToggle }: SentenceProps) {
  return (
    <>
      <span
        id={sentenceId(signIn.id)}
        className="cb-sentence"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          onToggle();
        }}
      >
        {signInSentence(signIn)}
      </span>{' '}
    </>
  );
}

export function BriefingSignIns({ camp }: { camp: SignInCamp }) {
  const [editing, setEditing] = useState<Editing>(null);
  const available = desktopBrowser() !== null;
  const signInsApi = usePlaceApi(createSignInsApi);
  const query = useQuery({
    queryKey: signInKeys.project(camp.id),
    queryFn: () => signInsApi.list(camp.id),
    enabled: available,
  });
  const signIns = query.data ?? [];
  const edited = signIns.find((signIn) => signIn.id === editing) ?? null;
  const close = (focusId: string) => {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(focusId)?.focus());
  };
  const addId = `camp-sign-in-add-${camp.id}`;
  return (
    <section className="cb-part cb-signins" aria-label={`Sign-ins in ${camp.name}`}>
      <b>Sign-ins.</b> {!available && <span className="signin-quiet">{SIGN_INS_NEED_APP}</span>}
      {available && query.isSuccess && signIns.length === 0 && (
        <span className="signin-quiet">{NONE}</span>
      )}
      {signIns.map((signIn) => (
        <Sentence
          key={signIn.id}
          signIn={signIn}
          open={editing === signIn.id}
          onToggle={() => setEditing(editing === signIn.id ? null : signIn.id)}
        />
      ))}
      {query.error && (
        <p className="cb-problem" role="alert">
          {query.error.message}
        </p>
      )}
      {signIns.map((signIn) => (
        <AddThisSite key={signIn.id} camp={camp} signIn={signIn} />
      ))}
      {edited && (
        <SignInForm
          key={edited.id}
          camp={camp}
          saved={edited}
          onDone={() => close(sentenceId(edited.id))}
        />
      )}
      {editing === 'new' && <SignInForm camp={camp} saved={null} onDone={() => close(addId)} />}
      <p className="signin-acts">
        <button
          id={addId}
          type="button"
          className="btn line sm"
          disabled={!available}
          aria-expanded={editing === 'new'}
          onClick={() => setEditing(editing === 'new' ? null : 'new')}
        >
          Add a sign-in
        </button>
        <DocLink
          topic="saved sign-ins"
          doc={{ page: 'use-the-browser', heading: 'save-a-test-sign-in' }}
        />
      </p>
    </section>
  );
}
