import type { PendingAction } from '@cbr-maw/contracts';
import { Badge, Button, Checkbox, Spinner } from '@cbr-maw/design-system';
import { ShieldAlert } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';

/**
 * 挂起动作卡：agent 已停下等待人工点击。
 *
 * L1 单击即执行；L2 必须先勾选风险说明，避免外部抓取、不可逆操作被误触。
 * 点击后由调用方执行页面真实动作，再把结果回传服务端，同一条 run 继续。
 */
export const ActionRequestCard: React.FC<{
  pending: PendingAction;
  busy: boolean;
  onResolve: (decision: 'approve' | 'reject', confirmed: boolean) => void;
}> = ({ pending, busy, onResolve }) => {
  const [acknowledged, setAcknowledged] = useState(false);
  const needsConfirm = pending.risk === 'L2';
  const canApprove = !busy && (!needsConfirm || acknowledged);

  return (
    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-base)]">
      <div className="flex items-start gap-2 px-3 py-2.5">
        <ShieldAlert
          className="mt-0.5 size-4 shrink-0 text-[var(--warn-ink)]"
          strokeWidth={1.7}
          aria-hidden
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-dense font-medium text-[var(--text-primary)]">
              需要你确认：{pending.label}
            </span>
            <Badge tone={needsConfirm ? 'danger' : 'warn'}>{needsConfirm ? '高风险' : '待确认'}</Badge>
          </div>
          <p className="text-dense leading-relaxed text-[var(--text-secondary)]">{pending.reason}</p>
          {pending.action_preview ? (
            <p className="text-meta leading-relaxed text-[var(--text-tertiary)]">{pending.action_preview}</p>
          ) : null}
        </div>
      </div>

      {needsConfirm ? (
        <div className="flex items-start gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
          <Checkbox
            id={`risk-ack-${pending.request_id}`}
            className="mt-0.5"
            checked={acknowledged}
            disabled={busy}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <label
            htmlFor={`risk-ack-${pending.request_id}`}
            className="cursor-pointer text-meta leading-relaxed text-[var(--text-secondary)]"
          >
            我已了解该动作的后果，确认执行。
          </label>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-1.5 border-t border-[var(--border-subtle)] px-3 py-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onResolve('reject', false)}>
          跳过
        </Button>
        <Button
          variant={needsConfirm ? 'danger' : 'primary'}
          size="sm"
          disabled={!canApprove}
          onClick={() => onResolve('approve', !needsConfirm || acknowledged)}
        >
          {busy ? <Spinner className="size-3" /> : null}
          执行
        </Button>
      </div>
    </div>
  );
};
