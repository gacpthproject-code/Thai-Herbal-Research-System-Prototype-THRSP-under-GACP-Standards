'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/primitives/badge';
import { formatWorkspaceWhen } from '@/lib/workspace/map-workspace-data';
import type { QueueSlaState, QueueSummaryRow } from '@/lib/workspace/workspace-types';
import { QueueColumnToggles, type QueueColumnKey } from './queue-column-toggles';

const SLA_LABEL: Record<QueueSlaState, string> = {
  on_track: 'ตามกำหนด',
  due_soon: 'ใกล้ครบกำหนด',
  overdue: 'เกินกำหนด',
  unknown: 'ไม่มีกำหนด',
};

const SLA_TONE: Record<QueueSlaState, 'neutral' | 'info' | 'warning' | 'danger'> = {
  on_track: 'info',
  due_soon: 'warning',
  overdue: 'danger',
  unknown: 'neutral',
};

export function QueueSummaryTable({
  rows,
  suppressApplicationNumbers = false,
}: {
  rows: QueueSummaryRow[];
  suppressApplicationNumbers?: boolean;
}) {
  return (
    <QueueColumnToggles>
      {(visible) => (
        <QueueTable
          rows={rows}
          visible={visible}
          suppressApplicationNumbers={suppressApplicationNumbers}
        />
      )}
    </QueueColumnToggles>
  );
}

function QueueTable({
  rows,
  visible,
  suppressApplicationNumbers,
}: {
  rows: QueueSummaryRow[];
  visible: ReadonlySet<QueueColumnKey>;
  suppressApplicationNumbers: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            {visible.has('application') && <th className="px-2 py-2 font-medium">คำขอ</th>}
            {visible.has('applicant') && <th className="px-2 py-2 font-medium">ผู้ยื่น</th>}
            {visible.has('status') && <th className="px-2 py-2 font-medium">สถานะ</th>}
            {visible.has('sla') && <th className="px-2 py-2 font-medium">กำหนดเวลา</th>}
            {visible.has('updated') && <th className="px-2 py-2 font-medium">อัปเดต</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60">
              {visible.has('application') && (
                <td className="px-2 py-2">
                  <Link href={row.href} className="font-medium text-foreground hover:underline">
                    {suppressApplicationNumbers ? 'เปิดคำขอ' : row.applicationNumber}
                  </Link>
                </td>
              )}
              {visible.has('applicant') && <td className="px-2 py-2">{row.applicantName}</td>}
              {visible.has('status') && (
                <td className="px-2 py-2">
                  <Badge tone="neutral">{row.statusLabel}</Badge>
                </td>
              )}
              {visible.has('sla') && (
                <td className="px-2 py-2">
                  <span data-testid={row.sla === 'overdue' ? 'dashboard-sla-aging-badge' : undefined}>
                    <Badge tone={SLA_TONE[row.sla]}>{SLA_LABEL[row.sla]}</Badge>
                  </span>
                </td>
              )}
              {visible.has('updated') && (
                <td className="px-2 py-2 text-muted-foreground">{formatWorkspaceWhen(row.updatedAt)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
