import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Select, Space, Tag, Tooltip } from 'antd';
import type { FormInstance, FormListFieldData } from 'antd';
import type { StepType } from '../../api/types';
import { defaultStep } from '../../lib/step-defaults';
import type { StepFormValue } from '../../lib/workflow-form';
import { StepFields } from './StepFields';

const types: StepType[] = ['http', 'condition', 'delay'];

interface Props {
  field: FormListFieldData;
  index: number;
  total: number;
  form: FormInstance;
  stepKeys: string[];
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
}

export function StepCard({ field, index, total, form, stepKeys, onRemove, onMove }: Props) {
  const current = (Form.useWatch(['steps', field.name], form) ?? {}) as Partial<StepFormValue>;
  const type = current.type ?? 'http';
  const targets = stepKeys
    .filter((key) => key !== current.stepKey)
    .map((key) => ({ value: key, label: key }));

  const changeType = (next: StepType) => {
    const steps = (form.getFieldValue('steps') as StepFormValue[] | undefined) ?? [];
    const existing = steps.map((step) => step.stepKey).filter((key) => key !== current.stepKey);
    const replacement = defaultStep(next, existing);
    // Giữ cạnh nối hiện có để đổi loại bước không làm đứt graph
    const preserved =
      next === 'condition'
        ? {
            onTrueStepKey: current.onTrueStepKey ?? current.nextStepKey ?? null,
            onFalseStepKey: current.onFalseStepKey ?? null,
            nextStepKey: null,
          }
        : {
            nextStepKey:
              current.nextStepKey ?? (current.type === 'condition' ? current.onTrueStepKey : null) ?? null,
            onTrueStepKey: null,
            onFalseStepKey: null,
          };
    form.setFieldValue(['steps', field.name], {
      ...replacement,
      ...preserved,
      stepKey: current.stepKey ?? replacement.stepKey,
    });
  };

  return (
    <Card
      size="small"
      title={
        <Space>
          <Tag>#{index + 1}</Tag>
          {index === 0 ? <Tag color="blue">Bắt đầu</Tag> : null}
        </Space>
      }
      extra={
        <Space>
          <Tooltip title="Lên">
            <Button
              size="small"
              icon={<ArrowUpOutlined />}
              disabled={index === 0}
              onClick={() => onMove(index, index - 1)}
            />
          </Tooltip>
          <Tooltip title="Xuống">
            <Button
              size="small"
              icon={<ArrowDownOutlined />}
              disabled={index === total - 1}
              onClick={() => onMove(index, index + 1)}
            />
          </Tooltip>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            disabled={total === 1}
            onClick={() => onRemove(index)}
          >
            Xóa bước
          </Button>
        </Space>
      }
      style={{ marginBottom: 16 }}
    >
      <Space wrap align="start">
        <Form.Item
          label="Key"
          name={[field.name, 'stepKey']}
          rules={[
            { required: true, message: 'Nhập key' },
            { pattern: /^[a-zA-Z0-9_-]+$/, message: 'Chỉ chữ, số, _ hoặc -' },
          ]}
        >
          <Input style={{ width: 180 }} />
        </Form.Item>
        <Form.Item label="Loại" name={[field.name, 'type']} rules={[{ required: true }]}>
          <Select
            style={{ width: 140 }}
            options={types.map((value) => ({ value, label: value }))}
            onChange={changeType}
          />
        </Form.Item>
        {type === 'condition' ? (
          <>
            <Form.Item label="Nhánh true" name={[field.name, 'onTrueStepKey']}>
              <Select allowClear placeholder="Kết thúc" options={targets} style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="Nhánh false" name={[field.name, 'onFalseStepKey']}>
              <Select allowClear placeholder="Kết thúc" options={targets} style={{ width: 200 }} />
            </Form.Item>
          </>
        ) : (
          <Form.Item label="Bước tiếp theo" name={[field.name, 'nextStepKey']}>
            <Select allowClear placeholder="Kết thúc" options={targets} style={{ width: 200 }} />
          </Form.Item>
        )}
      </Space>

      <StepFields name={field.name} type={type} />
    </Card>
  );
}
