import type { DecisionCard } from '@cbr-maw/contracts';
import { useQuery } from '@tanstack/react-query';
import { fetchAgentSuggestions } from '../../lib/api';

export interface SuggestionContext {
  space: string;
  title: string;
  facts: Array<{ label: string; value: string }>;
}

/**
 * 追问建议全部由服务端根据页面事实生成，客户端不保留任何兜底问题。
 * 没有上下文、模型未配置或生成失败时，界面就不显示建议。
 */
export function usePageSuggestions(params: {
  asOf: string;
  context: SuggestionContext;
  contextCard?: DecisionCard | null;
  enabled?: boolean;
}) {
  const facts = params.context.facts.filter(
    (fact) => fact.value && fact.value !== '—' && fact.label !== '时点',
  );
  const key = JSON.stringify({
    space: params.context.space,
    title: params.context.title,
    facts,
    asOf: params.asOf.slice(0, 13),
    run: params.contextCard?.run_id ?? null,
    conflicts: params.contextCard?.verification?.unresolved_conflicts ?? null,
    cfsi: params.contextCard?.cfsi_value ?? null,
  });
  const enabled = (params.enabled ?? true) && (facts.length > 0 || Boolean(params.contextCard));

  const query = useQuery({
    queryKey: ['agent-suggestions', key],
    queryFn: () =>
      fetchAgentSuggestions({
        asOf: params.asOf,
        pageContext: {
          space: params.context.space,
          title: params.context.title,
          facts,
        },
        contextCard: params.contextCard,
      }),
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
  });

  return {
    questions: query.data?.questions ?? [],
    loading: enabled && query.isLoading,
  };
}
