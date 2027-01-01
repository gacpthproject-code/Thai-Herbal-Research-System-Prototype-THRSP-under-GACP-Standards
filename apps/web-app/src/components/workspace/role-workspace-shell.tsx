import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives/card';
import { formatWorkspaceWhen } from '@/lib/workspace/map-workspace-data';
import type { RoleWorkspaceModel, WorkspaceKpiTone } from '@/lib/workspace/workspace-types';
import { QueueSummaryTable } from './queue-summary-table';
import { WorkspaceRefreshButton } from './workspace-refresh-button';

const KPI_TONE: Record<WorkspaceKpiTone, string> = {
  neutral: 'border-border bg-card',
  info: 'border-sky-200 bg-sky-50',
  warning: 'border-amber-200 bg-amber-50',
  danger: 'border-red-200 bg-red-50',
  success: 'border-leaf-300 bg-leaf-soft',
};

function kpiDisplay(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('th-TH');
}

export function RoleWorkspaceShell({
  model,
  suppressApplicationNumbers = false,
}: {
  model: RoleWorkspaceModel;
  suppressApplicationNumbers?: boolean;
}) {
  const title = model.config?.title || 'พื้นที่ทำงานเจ้าหน้าที่';
  const subtitle = model.config?.subtitle || 'บทบาทนี้ไม่มีวิดเจ็ตผู้ดูแลระบบ';
  const nav = model.config?.nav ?? [];

  return (
    <div className="animate-fade-in space-y-4" data-testid="workspace-shell">
      <header className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs text-muted-foreground">
            {model.firstName ? `ยินดีต้อนรับ ${model.firstName}` : 'ยินดีต้อนรับ'}
          </p>
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <WorkspaceRefreshButton label="รีเฟรช" />
      </header>

      {model.fetchError && (
        <Card
          data-testid="dashboard-fetch-error"
          className="rounded-xl border border-destructive/30 bg-card p-4"
          role="alert"
          aria-live="polite"
        >
          <CardContent className="space-y-2 p-0">
            <h2 className="text-sm font-semibold text-destructive">Unable to load data</h2>
            <p className="text-sm text-muted-foreground">{model.fetchError}</p>
            <WorkspaceRefreshButton label="ลองอีกครั้ง" />
          </CardContent>
        </Card>
      )}

      {nav.length > 0 && (
        <nav aria-label="เมนูพื้นที่ทำงาน" className="flex flex-wrap gap-2" data-testid="workspace-nav">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-sm text-foreground hover:bg-muted/50"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}

      <section data-testid="workspace-kpi-strip" aria-label="ตัวชี้วัด">
        {model.kpis.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            ยังไม่มีตัวชี้วัดจากแหล่งข้อมูล
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {model.kpis.map((metric) => {
              const body = (
                <div className={`rounded-xl border p-4 ${KPI_TONE[metric.tone]}`}>
                  <p className="text-xs text-muted-foreground">{metric.label}</p>
                  <p className="mt-1 text-2xl font-semibold text-foreground">{kpiDisplay(metric.value)}</p>
                </div>
              );
              return metric.href ? (
                <Link key={metric.id} href={metric.href} className="block">
                  {body}
                </Link>
              ) : (
                <div key={metric.id}>{body}</div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="lg:col-span-2" data-testid="workspace-queue">
          <Card className="rounded-xl border border-border">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">สรุปคิวงาน</CardTitle>
            </CardHeader>
            <CardContent>
              {model.queue.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">ไม่มีรายการในคิว</p>
              ) : (
                <QueueSummaryTable
                  rows={model.queue}
                  suppressApplicationNumbers={suppressApplicationNumbers}
                />
              )}
            </CardContent>
          </Card>
        </section>

        <div className="space-y-4">
          <section data-testid="workspace-tasks">
            <Card className="rounded-xl border border-border">
              <CardHeader>
                <CardTitle className="text-sm font-semibold">งานตามบทบาท</CardTitle>
              </CardHeader>
              <CardContent>
                {model.tasks.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">ไม่มีงานที่เปิดให้บทบาทนี้</p>
                ) : (
                  <ul className="space-y-2">
                    {model.tasks.map((task) => (
                      <li key={task.id}>
                        <Link href={task.href} className="text-sm font-medium text-primary hover:underline">
                          {task.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>

          {model.config?.showCertificationApprovalActions && (
            <section data-testid="workspace-approval-actions">
              <Card className="rounded-xl border border-border">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">การตัดสินให้การรับรอง</CardTitle>
                </CardHeader>
                <CardContent>
                  <Link href="/provider/certification-decisions" className="text-sm font-medium text-primary hover:underline">
                    เปิดคิวตัดสิน
                  </Link>
                </CardContent>
              </Card>
            </section>
          )}

          {model.config?.showDtamAdminWidgets && (
            <section data-testid="workspace-dtam-admin">
              <Card className="rounded-xl border border-border">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">เครื่องมือผู้ดูแลระบบกรม</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <Link href="/provider/datasets" className="text-sm font-medium text-primary hover:underline">
                    ส่งออกคลังข้อมูล
                  </Link>
                  <Link href="/admin/users" className="text-sm font-medium text-primary hover:underline">
                    จัดการผู้ใช้
                  </Link>
                </CardContent>
              </Card>
            </section>
          )}

          <section data-testid="workspace-activity">
            <Card className="rounded-xl border border-border">
              <CardHeader>
                <CardTitle className="text-sm font-semibold">กิจกรรมล่าสุด</CardTitle>
              </CardHeader>
              <CardContent>
                {model.activity.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">ไม่มีกิจกรรมล่าสุด</p>
                ) : (
                  <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-border">
                    {model.activity.map((item) => (
                      <li key={item.id} className="relative pl-6">
                        <span className="absolute left-1.5 top-2 h-2 w-2 rounded-full bg-muted-foreground/40 ring-2 ring-card" />
                        {item.href ? (
                          <Link href={item.href} className="text-sm font-medium text-foreground hover:underline">
                            {suppressApplicationNumbers ? item.detail : item.title}
                          </Link>
                        ) : (
                          <p className="text-sm font-medium text-foreground">
                            {suppressApplicationNumbers ? item.detail : item.title}
                          </p>
                        )}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.detail} · {formatWorkspaceWhen(item.occurredAt)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </section>
        </div>
      </div>
    </div>
  );
}
