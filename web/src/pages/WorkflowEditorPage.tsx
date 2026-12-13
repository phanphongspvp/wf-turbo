import { useState } from 'react';
import { Alert, App as AntApp, Button, Form, Input, Select, Space, Spin, Switch, Typography } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { createWorkflow, getWorkflow, updateWorkflow } from '../api/workflows';
import { ApiError } from '../api/client';
import type { ConcurrencyPolicy } from '../api/types';
import { JsonPreview } from '../components/workflow/JsonPreview';
import { StepCard } from '../components/workflow/StepCard';
import { defaultStep } from '../lib/step-defaults';
import { validateWorkflowGraph, type GraphIssue } from '../lib/workflow-graph';
import {
  toFormValues,
  toWorkflowPayload,
  type StepFormValue,
  type WorkflowFormValues,
} from '../lib/workflow-form';

const policies: ConcurrencyPolicy[] = ['FORBID', 'ALLOW', 'REPLACE'];

export function WorkflowEditorPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const [form] = Form.useForm<WorkflowFormValues>();
  const [graphIssues, setGraphIssues] = useState<GraphIssue[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const workflowQuery = useQuery({
    queryKey: ['workflow', id],
    queryFn: () => getWorkflow(id as string),
    enabled: editing,
  });

  const steps = Form.useWatch('steps', form) as StepFormValue[] | undefined;
  const stepKeys = (steps ?? []).map((step) => step.stepKey).filter(Boolean);

  if (editing && workflowQuery.isLoading) return <Spin />;
  if (editing && workflowQuery.error) {
    return (
      <Alert
        type="error"
        message={
          workflowQuery.error instanceof ApiError
            ? workflowQuery.error.message
            : 'Không tải được workflow.'
        }
      />
    );
  }

  const initialValues: WorkflowFormValues =
    editing && workflowQuery.data
      ? toFormValues(workflowQuery.data)
      : {
          name: '',
          description: '',
          isActive: true,
          concurrencyPolicy: 'FORBID',
          steps: [defaultStep('http', [])],
        };

  const submit = async (values: WorkflowFormValues) => {
    const issues = validateWorkflowGraph(values.steps);
    setGraphIssues(issues);
    if (issues.length > 0) {
      setSubmitError(null);
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      const payload = toWorkflowPayload(values);
      const saved = id ? await updateWorkflow(id, payload) : await createWorkflow(payload);
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success('Đã lưu workflow.');
      navigate(`/workflows/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WORKFLOW_VERSION_CONFLICT') {
        setSubmitError('Workflow vừa được cập nhật ở nơi khác. Tải lại trang để lấy bản mới nhất.');
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Không lưu được workflow.');
      }
    } finally {
      setSaving(false);
    }
  };

  const showPreview = () => {
    try {
      setPreview(JSON.stringify(toWorkflowPayload(form.getFieldsValue(true)), null, 2));
      setSubmitError(null);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Không tạo được JSON.');
    }
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          {editing ? 'Sửa workflow' : 'Tạo workflow'}
        </Typography.Title>
        <Space>
          <Button onClick={showPreview}>Xem JSON</Button>
          <Button onClick={() => navigate(-1)}>Hủy</Button>
          <Button type="primary" loading={saving} onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      </Space>

      {graphIssues.length > 0 ? (
        <Alert
          type="error"
          message="Workflow chưa hợp lệ"
          description={
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {graphIssues.map((issue) => (
                <li key={`${issue.stepKey ?? ''}-${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          }
        />
      ) : null}

      {submitError ? <Alert type="error" message={submitError} /> : null}

      <Form<WorkflowFormValues>
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={submit}
      >
        <Space wrap align="start">
          <Form.Item
            label="Tên"
            name="name"
            rules={[{ required: true, message: 'Nhập tên workflow' }, { max: 150 }]}
            style={{ minWidth: 320 }}
          >
            <Input />
          </Form.Item>
          <Form.Item label="Mô tả" name="description" style={{ minWidth: 420 }}>
            <Input />
          </Form.Item>
          <Form.Item label="Policy" name="concurrencyPolicy">
            <Select options={policies.map((value) => ({ value, label: value }))} style={{ width: 130 }} />
          </Form.Item>
          <Form.Item label="Active" name="isActive" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Space>

        <Form.List name="steps">
          {(fields, { add, remove, move }) => {
            const addStep = () => {
              const current = (form.getFieldValue('steps') as StepFormValue[] | undefined) ?? [];
              const next = defaultStep('http', current.map((step) => step.stepKey));
              const last = current[current.length - 1];
              if (last && last.type !== 'condition' && !last.nextStepKey) {
                form.setFieldValue(['steps', current.length - 1, 'nextStepKey'], next.stepKey);
              }
              add(next);
            };

            return (
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                {fields.map((field, index) => (
                  <StepCard
                    key={field.key}
                    field={field}
                    index={index}
                    total={fields.length}
                    form={form}
                    stepKeys={stepKeys}
                    onRemove={remove}
                    onMove={move}
                  />
                ))}
                <Button block onClick={addStep} disabled={fields.length >= 100}>
                  Thêm bước
                </Button>
              </Space>
            );
          }}
        </Form.List>
      </Form>

      <JsonPreview open={preview !== null} json={preview ?? ''} onClose={() => setPreview(null)} />
    </Space>
  );
}
