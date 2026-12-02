import React from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Database,
  Gift,
  Layers,
  Monitor,
  Radio,
  Shield,
  Tag,
  Users,
  Wifi,
} from 'lucide-react';
import {
  Badge,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';
import type { AdminOverviewResponse } from '@/services/superAdminApi';
import { formatDateTime, formatUptime, ROLE_META } from './adminShared';

export type AdminSectionId =
  | 'overview'
  | 'users'
  | 'participants'
  | 'categories'
  | 'prizes'
  | 'draws'
  | 'winners'
  | 'database'
  | 'audit-logs'
  | 'settings';

interface AdminOverviewSectionProps {
  overview: AdminOverviewResponse | null;
  onSelectSection: (section: AdminSectionId) => void;
}

export const AdminOverviewSection: React.FC<AdminOverviewSectionProps> = ({
  overview,
  onSelectSection,
}) => {
  if (!overview) {
    return (
      <Panel>
        <PanelBody>
          <EmptyState
            title="Overview data unavailable"
            description="Could not load system overview statistics from the Central Server."
          />
        </PanelBody>
      </Panel>
    );
  }

  const { stats, system_status } = overview;

  const statCards = [
    {
      label: 'Total Participants',
      value: stats.total_participants.toLocaleString(),
      sub: `${stats.active_participants.toLocaleString()} eligible · ${stats.disqualified_participants.toLocaleString()} disqualified`,
      icon: Users,
      accent: 'text-sky-300',
      section: 'participants' as AdminSectionId,
    },
    {
      label: 'Total Categories',
      value: stats.total_categories.toLocaleString(),
      sub: `${stats.active_categories.toLocaleString()} active divisions`,
      icon: Tag,
      accent: 'text-[#20B8A0]',
      section: 'categories' as AdminSectionId,
    },
    {
      label: 'Total Prizes & Stock',
      value: `${stats.total_prizes} (${stats.total_prize_quantity})`,
      sub: `${stats.active_prizes} active · ${stats.available_prize_quantity} remaining`,
      icon: Gift,
      accent: 'text-amber-300',
      section: 'prizes' as AdminSectionId,
    },
    {
      label: 'Distributed Prizes',
      value: stats.distributed_prizes.toLocaleString(),
      sub: `${stats.total_confirmed_winners.toLocaleString()} confirmed winners`,
      icon: Award,
      accent: 'text-emerald-300',
      section: 'winners' as AdminSectionId,
    },
    {
      label: 'Active / Pending Draws',
      value: stats.total_pending_draws.toLocaleString(),
      sub: `${stats.total_draw_sessions} total sessions · ${stats.total_invalidated_draws} invalidated`,
      icon: Layers,
      accent: 'text-amber-300',
      section: 'draws' as AdminSectionId,
    },
    {
      label: 'Registered Users',
      value: stats.total_users.toLocaleString(),
      sub: `${stats.active_users} active accounts`,
      icon: Shield,
      accent: 'text-sky-300',
      section: 'users' as AdminSectionId,
    },
    {
      label: 'Active Auth Sessions',
      value: stats.active_user_sessions.toLocaleString(),
      sub: `${stats.ineligible_participants} inactive participants`,
      icon: Activity,
      accent: 'text-[#20B8A0]',
      section: 'users' as AdminSectionId,
    },
    {
      label: 'Connected WS Clients',
      value: system_status.connected_clients_count.toLocaleString(),
      sub: `${system_status.projector_clients_count} projector · ${system_status.operator_clients_count} operator`,
      icon: Wifi,
      accent: 'text-emerald-300',
      section: 'database' as AdminSectionId,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onSelectSection(card.section)}
              className="text-left rounded-xl border border-[#1B3654] bg-[#071B32] hover:border-[#2E5782] hover:bg-[#0A223D] transition-colors p-4 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#9BAFC2]">
                  {card.label}
                </span>
                <Icon className={`w-4 h-4 ${card.accent}`} />
              </div>
              <div className="text-2xl font-bold tracking-tight text-[#F5F8FC]">{card.value}</div>
              <div className="text-[11px] text-[#8EA6BF] truncate">{card.sub}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel>
          <PanelHeader
            title="Live System Infrastructure Status"
            subtitle={`State Revision #${system_status.revision} · Uptime ${formatUptime(system_status.uptime_seconds)}`}
            action={
              <Badge tone={system_status.central_server === 'online' ? 'teal' : 'danger'}>
                {system_status.central_server.toUpperCase()}
              </Badge>
            }
          />
          <PanelBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#9BAFC2]">
                  <Database className="w-4 h-4 text-[#20B8A0]" />
                  <span>Database Engine</span>
                </div>
                <Badge tone={system_status.database_status === 'connected' ? 'teal' : 'danger'}>
                  {system_status.database_status.toUpperCase()}
                </Badge>
              </div>
              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#9BAFC2]">
                  <Radio className="w-4 h-4 text-sky-400" />
                  <span>WebSocket Sync</span>
                </div>
                <Badge tone="blue">{system_status.websocket_status.toUpperCase()}</Badge>
              </div>
              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#9BAFC2]">
                  <Monitor className="w-4 h-4 text-amber-300" />
                  <span>Stage Room Scene</span>
                </div>
                <span className="font-mono text-[11px] text-[#F5F8FC]">
                  {system_status.stage_scene} (#{system_status.stage_revision})
                </span>
              </div>
              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#9BAFC2]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Projector Displays</span>
                </div>
                <span className="font-mono text-[11px] text-[#F5F8FC]">
                  {system_status.projector_clients_count} connected
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9BAFC2] mb-2">
                Connected WebSocket Endpoints ({system_status.connected_clients.length})
              </div>
              {system_status.connected_clients.length === 0 ? (
                <div className="rounded-lg border border-[#1B3654] bg-[#091D35] px-3 py-3 text-xs text-[#8EA6BF]">
                  No active WebSocket clients connected right now.
                </div>
              ) : (
                <TableWrapper>
                  <Table>
                    <thead>
                      <tr>
                        <Th>Role</Th>
                        <Th>User / Device</Th>
                        <Th>IP</Th>
                        <Th>Last Seen</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {system_status.connected_clients.map((client) => (
                        <tr key={client.client_id} className="border-t border-[#152D49]">
                          <Td>
                            <Badge
                              tone={
                                ROLE_META[client.role as keyof typeof ROLE_META]?.tone || 'neutral'
                              }
                            >
                              {client.role}
                            </Badge>
                          </Td>
                          <Td className="text-xs text-[#F5F8FC]">
                            {client.username || client.device_name || client.client_id}
                          </Td>
                          <Td className="font-mono text-[11px] text-[#9BAFC2]">{client.ip}</Td>
                          <Td className="text-[11px] text-[#9BAFC2]">
                            {formatDateTime(client.last_seen_at)}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </TableWrapper>
              )}
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader
            title="Active / Pending Draw Monitor"
            subtitle="Read-only feed of unconfirmed draw records requiring verification"
            action={
              <button
                type="button"
                onClick={() => onSelectSection('draws')}
                className="text-xs font-medium text-sky-300 hover:text-sky-200"
              >
                Open Draw Management
              </button>
            }
          />
          <PanelBody>
            {stats.active_draw_records.length === 0 ? (
              <EmptyState
                title="No pending draws"
                description="All draw sessions have been finalized, confirmed, or closed."
              />
            ) : (
              <TableWrapper>
                <Table>
                  <thead>
                    <tr>
                      <Th>Bib</Th>
                      <Th>Participant</Th>
                      <Th>Prize</Th>
                      <Th>Status</Th>
                      <Th>Drawn At</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.active_draw_records.slice(0, 8).map((draw) => (
                      <tr key={draw.id} className="border-t border-[#152D49]">
                        <Td className="font-mono text-xs text-amber-300">
                          {draw.bib_number_snapshot}
                        </Td>
                        <Td className="text-xs text-[#F5F8FC]">{draw.participant_name_snapshot}</Td>
                        <Td className="text-xs text-[#9BAFC2]">{draw.prize_name}</Td>
                        <Td>
                          <Badge tone="gold">{draw.draw_status}</Badge>
                        </Td>
                        <Td className="text-[11px] text-[#9BAFC2]">
                          {formatDateTime(draw.drawn_at)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableWrapper>
            )}
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          title="Recent System Activity Logs"
          subtitle="Immutable audit trail preview across authentication, draw control, and administrative updates"
          action={
            <button
              type="button"
              onClick={() => onSelectSection('audit-logs')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200"
            >
              View Full Audit Ledger
            </button>
          }
        />
        <PanelBody>
          {stats.recent_activity.length === 0 ? (
            <EmptyState
              title="No audit activity recorded yet"
              description="System actions will appear here automatically."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Timestamp</Th>
                    <Th>Actor</Th>
                    <Th>Action</Th>
                    <Th>Entity</Th>
                    <Th>Result</Th>
                    <Th>Details</Th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recent_activity.slice(0, 10).map((log) => (
                    <tr key={log.id} className="border-t border-[#152D49]">
                      <Td className="text-[11px] text-[#9BAFC2] whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </Td>
                      <Td className="text-xs text-[#F5F8FC]">
                        {log.actor_username || 'system'}
                        {log.actor_role && (
                          <span className="ml-1.5 text-[10px] text-[#8EA6BF]">
                            ({log.actor_role})
                          </span>
                        )}
                      </Td>
                      <Td className="font-mono text-[11px] text-sky-300">{log.action}</Td>
                      <Td className="text-xs text-[#9BAFC2]">
                        {log.entity_type}
                        {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}` : ''}
                      </Td>
                      <Td>
                        <Badge
                          tone={
                            log.result === 'denied'
                              ? 'danger'
                              : log.result === 'failed'
                                ? 'gold'
                                : 'teal'
                          }
                        >
                          {log.result || 'success'}
                        </Badge>
                      </Td>
                      <Td className="text-xs text-[#D5E1EC] max-w-md truncate">{log.details}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
};
