import type { RoleId, ToolName } from '@cbr-maw/contracts';

export interface RolePolicy {
  tool_permissions: string[];
  info_permissions: string[];
  horizon_days: number;
  display_name: string;
  discrete_actions?: string[];
  action_labels_zh?: Record<string, string>;
  action_loss_matrix?: {
    high_stress: Record<string, number>;
    normal_stress: Record<string, number>;
  };
  thresholds: Record<string, number>;
  decision_loss_weights: Record<string, number>;
}

export class PermissionGate {
  constructor(private readonly roles: Record<string, RolePolicy>) {}

  canInvokeTool(role: RoleId, tool: ToolName | string): { allowed: boolean; reason?: string } {
    if (role === 'single') {
      return { allowed: true };
    }
    const normalized = role === 'institution' && !this.roles.institution ? 'financing' : role;
    const policy = this.roles[normalized];
    if (!policy) {
      return { allowed: false, reason: `未知角色 ${role}，按 default_deny 拒绝` };
    }
    if (!policy.tool_permissions.includes(tool)) {
      return {
        allowed: false,
        reason: `角色 ${policy.display_name} 无权调用工具 ${tool}（default_deny=true）`,
      };
    }
    return { allowed: true };
  }
}
