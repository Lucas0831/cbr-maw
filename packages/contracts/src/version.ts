export const CONTRACT_VERSION = '2.0.0';
export const A2UI_PROTOCOL_VERSION = 'a2ui/0.9-cbr';

export const TOOL_NAMES = [
  'risk_measure',
  'systemic_risk',
  'capital_flow',
  'funding_cost',
  'scenario',
  'forecast',
  'knowledge_search',
  'dimension_dispersion',
  'capital_linkage',
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];
