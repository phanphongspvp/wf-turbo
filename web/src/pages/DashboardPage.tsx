import { Alert, Button, Card, Col, Row, Space, Statistic, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { listExecutions } from '../api/executions';
import { listWorkflows } from '../api/workflows';
import { ApiError } from '../api/client';
import { ExecutionTable } from '../components/ExecutionTable';
import { summarize } from '../lib/dashboard';

export function DashboardPage() {
  const executions = useQuery({
    queryKey: ['executions', 'recent'],
    queryFn: () => listExecutions({ limit: 100 }),
    refetchInterval: 10_000,
  });
  const workflows = useQuery({
    queryKey: ['workflows'],
    queryFn: () => listWorkflows(),
  });

  const summary = summarize(executions.data?.data ?? []);
  const error = executions.error ?? workflows.error;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Dashboard
        </Typography.Title>
        <Button onClick={() => void executions.refetch()} loading={executions.isFetching}>
          Làm mới
        </Button>
      </Space>

      {error ? (
        <Alert
          type="error"
          message={error instanceof ApiError ? error.message : 'Không tải được dữ liệu dashboard.'}
        />
      ) : null}

      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Statistic title="Đang hoạt động (100 gần nhất)" value={summary.active} loading={executions.isLoading} />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Statistic title="Execution 24h (100 gần nhất)" value={summary.last24h} loading={executions.isLoading} />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Statistic
              title="Thất bại 24h (100 gần nhất)"
              value={summary.failed24h}
              valueStyle={{ color: summary.failed24h > 0 ? '#cf1322' : undefined }}
              loading={executions.isLoading}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Statistic title="Workflow (tối đa 100)" value={workflows.data?.data.length ?? 0} loading={workflows.isLoading} />
          </Card>
        </Col>
      </Row>

      <Card size="small" title="20 execution gần nhất">
        <ExecutionTable executions={summary.recent} loading={executions.isLoading} />
      </Card>
    </Space>
  );
}
