import { useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Descriptions,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getWorkflow } from '../api/workflows';
import { listWorkflowExecutions, startExecution } from '../api/executions';
import { ApiError } from '../api/client';
import type { ExecutionStatus, WorkflowStep } from '../api/types';
import { ExecutionTable } from '../components/ExecutionTable';
import { ScheduleSection } from '../components/ScheduleSection';
import { formatDateTime } from '../lib/format';

const statuses: ExecutionStatus[] = [
  'PENDING',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
];

export function WorkflowDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const [status, setStatus] = useState<ExecutionStatus | undefined>();

  const workflow = useQuery({
    queryKey: ['workflow', id],
    queryFn: () => getWorkflow(id as string),
    enabled: Boolean(id),
  });

  const executions = useInfiniteQuery({
    queryKey: ['executions', 'workflow', id, status],
    queryFn: ({ pageParam }) =>
      listWorkflowExecutions(id as string, { cursor: pageParam, limit: 20, status }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.pagination.hasMore ? last.pagination.nextCursor : undefined),
    enabled: Boolean(id),
  });

  const run = useMutation({
    mutationFn: () => startExecution(id as string, crypto.randomUUID()),
    onSuccess: (result) => {
      message.success('Đã đưa execution vào hàng đợi.');
      void queryClient.invalidateQueries({ queryKey: ['executions'] });
      navigate(`/executions/${result.executionId}`);
    },
    onError: (err) => {
      message.error(err instanceof ApiError ? err.message : 'Không chạy được workflow.');
    },
  });

  if (workflow.isLoading) return <Spin />;
  if (workflow.error || !workflow.data) {
    return (
      <Alert
        type="error"
        message={workflow.error instanceof ApiError ? workflow.error.message : 'Không tải được workflow.'}
      />
    );
  }

  const stepColumns = [
    { title: 'Key', dataIndex: 'stepKey', render: (key: string) => <Typography.Text code>{key}</Typography.Text> },
    { title: 'Loại', dataIndex: 'type' },
    {
      title: 'Đi tiếp',
      key: 'next',
      render: (_: unknown, step: WorkflowStep) =>
        step.type === 'condition'
          ? `true → ${step.onTrueStepKey ?? 'kết thúc'}, false → ${step.onFalseStepKey ?? 'kết thúc'}`
          : (step.nextStepKey ?? 'kết thúc'),
    },
  ];

  const items = executions.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Space>
          <Typography.Title level={2} style={{ margin: 0 }}>
            {workflow.data.name}
          </Typography.Title>
          <Tag color={workflow.data.isActive ? 'green' : 'default'}>
            {workflow.data.isActive ? 'Bật' : 'Tắt'}
          </Tag>
        </Space>
        <Space>
          <Button onClick={() => navigate(`/workflows/${workflow.data.id}/edit`)}>Sửa</Button>
          <Button type="primary" loading={run.isPending} onClick={() => run.mutate()}>
            Chạy ngay
          </Button>
        </Space>
      </Space>

      <Card size="small">
        <Descriptions column={{ xs: 1, md: 3 }} size="small">
          <Descriptions.Item label="Policy">{workflow.data.concurrencyPolicy}</Descriptions.Item>
          <Descriptions.Item label="Version">{workflow.data.version}</Descriptions.Item>
          <Descriptions.Item label="Cập nhật">
            {formatDateTime(workflow.data.updatedAt)}
          </Descriptions.Item>
          <Descriptions.Item label="Mô tả" span={3}>
            {workflow.data.description || '—'}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card size="small" title="Các bước">
        <Table<WorkflowStep>
          rowKey="stepKey"
          size="small"
          columns={stepColumns}
          dataSource={workflow.data.steps}
          pagination={false}
        />
      </Card>

      <ScheduleSection workflowId={workflow.data.id} />

      <Card
        size="small"
        title="Lịch sử execution"
        extra={
          <Space>
            <Select
              allowClear
              placeholder="Tất cả trạng thái"
              style={{ width: 190 }}
              value={status}
              onChange={(value) => setStatus(value)}
              options={statuses.map((value) => ({ value, label: value }))}
            />
            <Button onClick={() => void queryClient.resetQueries({ queryKey: ['executions', 'workflow', id, status] })}>
              Làm mới
            </Button>
          </Space>
        }
      >
        {executions.error ? (
          <Alert
            type="error"
            message={
              executions.error instanceof ApiError
                ? executions.error.message
                : 'Không tải được lịch sử execution.'
            }
          />
        ) : null}
        <ExecutionTable executions={items} loading={executions.isLoading} />
        <Space style={{ marginTop: 12, width: '100%', justifyContent: 'center' }}>
          {executions.hasNextPage ? (
            <Button loading={executions.isFetchingNextPage} onClick={() => void executions.fetchNextPage()}>
              Tải thêm
            </Button>
          ) : items.length > 0 ? (
            <Typography.Text type="secondary">Đã hết</Typography.Text>
          ) : null}
        </Space>
      </Card>

      <Link to="/workflows">← Quay lại danh sách workflow</Link>
    </Space>
  );
}
