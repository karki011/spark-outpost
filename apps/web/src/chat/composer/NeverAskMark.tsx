import './never-ask-mark.css';
import { useQuery } from '@tanstack/react-query';
import { createSparkRulesApi, sparkRulesKey } from '../../api/spark-rules.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { UnlockIcon } from '../../ui/icons.tsx';
import { useTooltip } from '../../ui/Tooltip.tsx';

const HINT =
  'Never ask is on: Spark’s rules don’t ask or refuse. Turn it off in Settings → Privacy & security → Spark rules.';

export function NeverAskMark() {
  const sparkRulesApi = usePlaceApi(createSparkRulesApi);
  const rules = useQuery({ queryKey: sparkRulesKey, queryFn: sparkRulesApi.get });
  const { triggerProps, tooltip } = useTooltip(HINT, { side: 'top' });
  if (!rules.data?.neverAsk) return null;
  return (
    <>
      <span className="never-ask-mark" role="status" tabIndex={0} {...triggerProps}>
        <UnlockIcon />
        Never ask
      </span>
      {tooltip}
    </>
  );
}
