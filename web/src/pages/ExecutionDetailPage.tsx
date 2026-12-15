import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Descriptions,
  Popconfirm,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { cancelExecution, getExecution, listLogs, retryExecution } from '../api/executions';
import { ApiError } from '../api/client';
import type { ExecutionStep } from '../api/types';
import { JsonView } from '../components/JsonView';
import { canCancel, canRetry } from '../lib/execution-actions';
import { formatDateTime, formatDuration, statusColor } from '../lib/format';

export function ExecutionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();

  const execution = useQuery({
    queryKey: ['execution', id],
    queryFn: () => getExecution(id as string),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && canCancel(status) ? 2000 : false;
    },
  });

  const logs = useQuery({
    queryKey: ['execution', id, 'logs'],
    queryFn: () => listLogs(id as string),
    enabled: Boolean(id),
    refetchInterval: () => (execution.data && canCancel(execution.data.status) ? 2000 : false),
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['execution', id] }),
      queryClient.invalidateQueries({ queryKey: ['executions'] }),
    ]);
  };

  const retry = useMutation({
    mutationFn: () => retryExecution(id as string, crypto.randomUUID()),
    onSuccess: async (result) => {
      message.success('Đã đưa execution vào hàng đợi retry.');
      await refresh();
      navigate(`/executions/${result.executionId}`);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : 'Không retry được.'),
  });

  const cancel = useMutation({
    mutationFn: () => cancelExecution(id as string),
    onSuccess: async () => {
      message.success('Đã hủy execution.');
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : 'Không hủy được.'),
  });

  if (execution.isLoading) return <Spin />;
  if (execution.error || !execution.data) {
    return (
      <Alert
        type="error"
        message={
          execution.error instanceof ApiError ? execution.error.message : 'Không tải được execution.'
        }
      />
    );
  }

  const data = execution.data;
  const columns = [
    {
      title: 'Bước',
      dataIndex: 'stepKey',
      render: (key: string) => <Typography.Text code>{key}</Typography.Text>,
    },
    { title: 'Loại', dataIndex: 'stepType', width: 100 },
    { title: 'Lượt', dataIndex: 'attempt', width: 70 },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 120,
      render: (status: string) => <Tag color={statusColor[status as keyof typeof statusColor]}>{status}</Tag>,
    },
    {
      title: 'Thời lượng',
      key: 'duration',
      width: 110,
      render: (_: unknown, step: ExecutionStep) => formatDuration(step.startedAt, step.finishedAt),
    },
    {
      title: 'Output',
      dataIndex: 'output',
      render: (value: unknown) => <JsonView value={value} />,
    },
    {
      title: 'Lỗi',
      dataIndex: 'errorMessage',
      render: (value: string | null) => (value ? <Typography.Text type="danger">{value}</Typography.Text> : '—'),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Space>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Execution {data.id.slice(0, 8)}
          </Typography.Title>
          <Tag color={statusColor[data.status]}>{data.status}</Tag>
        </Space>
        <Space>
          <Button onClick={() => void refresh()} loading={execution.isFetching}>
            Làm mới
          </Button>
          {canRetry(data.status) ? (
            <Button type="primary" loading={retry.isPending} onClick={() => retry.mutate()}>
              Retry
            </Button>
          ) : null}
          {canCancel(data.status) ? (
            <Popconfirm
              title="Hủy execution?"
              okText="Hủy execution"
              cancelText="Không"
              onConfirm={() => cancel.mutate()}
            >
              <Button danger loading={cancel.isPending}>
                Hủy
              </Button>
            </Popconfirm>
          ) : null}
        </Space>
      </Space>

      <Card size="small">
        <Descriptions column={{ xs: 1, md: 3 }} size="small">
          <Descriptions.Item label="Workflow">
            <Link to={`/workflows/${data.workflowId}`}>Xem workflow</Link>
          </Descriptions.Item>
          <Descriptions.Item label="Version">{data.workflowVersion}</Descriptions.Item>
          <Descriptions.Item label="Trigger">{data.triggerType}</Descriptions.Item>
          <Descriptions.Item label="Lượt / lỗi">
            {data.attempts} / {data.failureCount}
          </Descriptions.Item>
          <Descriptions.Item label="Bắt đầu">{formatDateTime(data.startedAt)}</Descriptions.Item>
          <Descriptions.Item label="Kết thúc">{formatDateTime(data.finishedAt)}</Descriptions.Item>
          <Descriptions.Item label="Retry kế tiếp">{formatDateTime(data.nextRetryAt)}</Descriptions.Item>
          <Descriptions.Item
            label={data.status === 'SKIPPED' ? 'Lý do bỏ qua' : 'Lỗi cuối'}
            span={3}
          >
            {data.errorMessage ? (
              <Typography.Text type={data.status === 'SKIPPED' ? undefined : 'danger'}>
                {data.errorMessage}
              </Typography.Text>
            ) : (
              '—'
            )}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card size="small" title="Các bước">
        <Table<ExecutionStep>
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={data.steps}
          pagination={false}
          scroll={{ x: 900 }}
        />
      </Card>

      <Card size="small" title="Log (200 dòng gần nhất)">
        {logs.error ? (
          <Alert
            type="error"
            message={logs.error instanceof ApiError ? logs.error.message : 'Không tải được log.'}
          />
        ) : null}
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          {(logs.data?.data ?? []).map((log) => (
            <Typography.Text key={log.id} style={{ fontFamily: 'monospace', fontSize: 12 }}>
              [{formatDateTime(log.createdAt)}] {log.level} — {log.message}
            </Typography.Text>
          ))}
          {logs.data && logs.data.data.length === 0 ? (
            <Typography.Text type="secondary">Chưa có log.</Typography.Text>
          ) : null}
        </Space>
      </Card>
    </Space>
  );
}
