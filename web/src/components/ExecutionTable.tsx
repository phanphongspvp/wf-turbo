import { Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Link } from 'react-router-dom';
import type { ExecutionSummary } from '../api/types';
import { formatDateTime, formatDuration, statusColor } from '../lib/format';

interface Props {
  executions: ExecutionSummary[];
  loading?: boolean;
}

export function ExecutionTable({ executions, loading }: Props) {
  const columns: ColumnsType<ExecutionSummary> = [
    {
      title: 'Workflow',
      dataIndex: 'workflowName',
      width: 180,
      render: (name: string, row) => <Link to={`/workflows/${row.workflowId}`}>{name}</Link>,
    },
    {
      title: 'Execution',
      dataIndex: 'id',
      render: (id: string) => <Link to={`/executions/${id}`}>{id.slice(0, 8)}</Link>,
      width: 120,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 110,
      render: (status: ExecutionSummary['status']) => (
        <Tag color={statusColor[status]}>{status}</Tag>
      ),
    },
    { title: 'Trigger', dataIndex: 'triggerType', width: 90 },
    {
      title: 'Lượt / lỗi',
      key: 'attempts',
      width: 100,
      render: (_, row) => `${row.attempts} / ${row.failureCount}`,
    },
    {
      title: 'Bắt đầu / tạo',
      key: 'startedAt',
      width: 170,
      render: (_, row) => formatDateTime(row.startedAt ?? row.createdAt),
    },
    {
      title: 'Thời lượng',
      key: 'duration',
      width: 100,
      render: (_, row) => formatDuration(row.startedAt, row.finishedAt),
    },
    {
      title: 'Lỗi',
      dataIndex: 'errorMessage',
      render: (value: string | null) =>
        value ? (
          <Tooltip title={value}>
            <span style={{ color: '#cf1322' }}>{value.length > 60 ? `${value.slice(0, 60)}…` : value}</span>
          </Tooltip>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <Table<ExecutionSummary>
      rowKey="id"
      size="small"
      loading={loading}
      columns={columns}
      dataSource={executions}
      pagination={false}
      scroll={{ x: 900 }}
    />
  );
}
