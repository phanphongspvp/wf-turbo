import { App as AntApp, Alert, Button, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Link, useNavigate } from 'react-router-dom';
import { deleteWorkflow, listWorkflows } from '../api/workflows';
import { startExecution } from '../api/executions';
import { ApiError } from '../api/client';
import type { Workflow } from '../api/types';

const policyColor: Record<string, string> = { ALLOW: 'blue', FORBID: 'orange', REPLACE: 'purple' };

export function WorkflowsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => listWorkflows(),
  });

  const run = useMutation({
    mutationFn: (id: string) => startExecution(id, crypto.randomUUID()),
    onSuccess: (result) => {
      message.success(`Đã đưa execution ${result.executionId.slice(0, 8)} vào hàng đợi.`);
      navigate(`/executions/${result.executionId}`);
    },
    onError: (err) => {
      message.error(err instanceof ApiError ? err.message : 'Không chạy được workflow.');
    },
  });

  const remove = useMutation({
    mutationFn: deleteWorkflow,
    onSuccess: async () => {
      message.success('Đã xóa workflow.');
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (err) => {
      message.error(err instanceof ApiError ? err.message : 'Không xóa được workflow.');
    },
  });

  const columns: ColumnsType<Workflow> = [
    {
      title: 'Tên',
      dataIndex: 'name',
      render: (_, workflow) => (
        <Space direction="vertical" size={0}>
          <Link to={`/workflows/${workflow.id}`}>{workflow.name}</Link>
          {workflow.description ? (
            <Typography.Text type="secondary">{workflow.description}</Typography.Text>
          ) : null}
        </Space>
      ),
    },
    { title: 'Bước', dataIndex: 'steps', render: (steps: unknown[]) => steps.length, width: 80 },
    {
      title: 'Policy',
      dataIndex: 'concurrencyPolicy',
      width: 100,
      render: (policy: string) => <Tag color={policyColor[policy]}>{policy}</Tag>,
    },
    {
      title: 'Active',
      dataIndex: 'isActive',
      width: 90,
      render: (active: boolean) => <Tag color={active ? 'green' : 'default'}>{active ? 'Bật' : 'Tắt'}</Tag>,
    },
    {
      title: 'Cập nhật',
      dataIndex: 'updatedAt',
      width: 160,
      render: (value: string) => dayjs(value).format('HH:mm DD/MM/YYYY'),
    },
    {
      title: '',
      key: 'actions',
      width: 280,
      render: (_, workflow) => (
        <Space wrap>
          <Button size="small" type="primary" loading={run.isPending} onClick={() => run.mutate(workflow.id)}>
            Chạy
          </Button>
          <Button size="small" onClick={() => navigate(`/workflows/${workflow.id}`)}>
            Sửa
          </Button>
          <Button size="small" onClick={() => navigate(`/workflows/${workflow.id}?tab=executions`)}>
            Lịch sử
          </Button>
          <Popconfirm
            title="Xóa workflow?"
            description="Workflow sẽ bị xóa mềm và các execution đang chạy bị hủy."
            okText="Xóa"
            cancelText="Hủy"
            onConfirm={() => remove.mutate(workflow.id)}
          >
            <Button size="small" danger loading={remove.isPending}>
              Xóa
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Workflows
        </Typography.Title>
        <Button type="primary" onClick={() => navigate('/workflows/new')}>
          Tạo workflow
        </Button>
      </Space>

      {error ? (
        <Alert
          type="error"
          message={error instanceof ApiError ? error.message : 'Không tải được danh sách workflow.'}
          action={<Button onClick={() => refetch()}>Thử lại</Button>}
        />
      ) : null}

      <Table<Workflow>
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={data?.data ?? []}
        pagination={false}
        scroll={{ x: 900 }}
      />
    </Space>
  );
}
