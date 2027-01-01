'use client';

import { useMemo, useState, type ReactNode } from 'react';

export type QueueColumnKey = 'application' | 'applicant' | 'status' | 'sla' | 'updated';

const COLUMN_LABELS: Record<QueueColumnKey, string> = {
  application: 'คำขอ',
  applicant: 'ผู้ยื่น',
  status: 'สถานะ',
  sla: 'กำหนดเวลา',
  updated: 'อัปเดต',
};

const ALL_COLUMNS: QueueColumnKey[] = ['application', 'applicant', 'status', 'sla', 'updated'];

export function QueueColumnToggles({
  children,
}: {
  children: (visible: ReadonlySet<QueueColumnKey>) => ReactNode;
}) {
  const [hidden, setHidden] = useState<QueueColumnKey[]>([]);
  const visible = useMemo(() => {
    const next = new Set(ALL_COLUMNS);
    for (const key of hidden) next.delete(key);
    if (next.size === 0) next.add('application');
    return next;
  }, [hidden]);

  return (
    <div className="space-y-3">
      <fieldset className="flex flex-wrap gap-3">
        <legend className="sr-only">คอลัมน์ที่แสดง</legend>
        {ALL_COLUMNS.map((key) => {
          const checked = visible.has(key);
          return (
            <label key={key} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => {
                  setHidden((current) => (
                    current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
                  ));
                }}
              />
              {COLUMN_LABELS[key]}
            </label>
          );
        })}
      </fieldset>
      {children(visible)}
    </div>
  );
}
