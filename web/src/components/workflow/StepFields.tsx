import { Button, Form, Input, InputNumber, Select, Space } from 'antd';
import type { StepType } from '../../api/types';
import type { ConditionOperator, HttpMethod, ValueType } from '../../lib/workflow-form';

const methods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const operators: ConditionOperator[] = ['eq', 'neq', 'gt', 'lt', 'contains'];
const valueTypes: ValueType[] = ['string', 'number', 'boolean'];

interface Props {
  name: number;
  type: StepType;
}

function HttpFields({ name }: { name: number }) {
  return (
    <>
      <Space wrap align="start">
        <Form.Item label="Method" name={[name, 'http', 'method']} rules={[{ required: true }]}>
          <Select options={methods.map((value) => ({ value, label: value }))} style={{ width: 110 }} />
        </Form.Item>
        <Form.Item
          label="URL"
          name={[name, 'http', 'url']}
          rules={[
            { required: true, message: 'Nhập URL' },
            { type: 'url', message: 'URL không hợp lệ' },
          ]}
          style={{ minWidth: 360 }}
        >
          <Input placeholder="https://example.com" />
        </Form.Item>
        <Form.Item label="Timeout (ms)" name={[name, 'http', 'timeoutMs']}>
          <InputNumber min={100} max={30000} step={500} placeholder="5000" style={{ width: 140 }} />
        </Form.Item>
      </Space>

      <Form.Item label="Headers">
        <Form.List name={[name, 'http', 'headers']}>
          {(fields, { add, remove }) => (
            <Space direction="vertical" style={{ width: '100%' }}>
              {fields.map((field) => (
                <Space key={field.key} align="start">
                  <Form.Item name={[field.name, 'key']} style={{ marginBottom: 8 }}>
                    <Input placeholder="Authorization" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'value']} style={{ marginBottom: 8 }}>
                    <Input placeholder="Bearer ${secret:token}" style={{ width: 320 }} />
                  </Form.Item>
                  <Button type="text" danger onClick={() => remove(field.name)}>
                    Xóa
                  </Button>
                </Space>
              ))}
              <Button size="small" onClick={() => add({ key: '', value: '' })}>
                Thêm header
              </Button>
            </Space>
          )}
        </Form.List>
      </Form.Item>

      <Form.Item
        label="Body (JSON)"
        name={[name, 'http', 'body']}
        tooltip="Để trống nếu không gửi body"
      >
        <Input.TextArea rows={4} placeholder='{"key":"value"}' />
      </Form.Item>
    </>
  );
}

function ConditionFields({ name }: { name: number }) {
  return (
    <Space wrap align="start">
      <Form.Item
        label="Field"
        name={[name, 'condition', 'field']}
        rules={[{ required: true, message: 'Nhập dot-path' }]}
        style={{ minWidth: 280 }}
      >
        <Input placeholder="steps.fetch.status" />
      </Form.Item>
      <Form.Item label="Operator" name={[name, 'condition', 'operator']} rules={[{ required: true }]}>
        <Select options={operators.map((value) => ({ value, label: value }))} style={{ width: 120 }} />
      </Form.Item>
      <Form.Item label="Kiểu value" name={[name, 'condition', 'valueType']} rules={[{ required: true }]}>
        <Select options={valueTypes.map((value) => ({ value, label: value }))} style={{ width: 120 }} />
      </Form.Item>
      <Form.Item
        label="Value"
        name={[name, 'condition', 'value']}
        rules={[
          { required: true, message: 'Nhập value' },
          ({ getFieldValue }) => ({
            validator: async (_rule, value) => {
              const valueType = getFieldValue([name, 'condition', 'valueType']);
              if (valueType === 'number' && (value === '' || Number.isNaN(Number(value)))) {
                throw new Error('Value phải là số');
              }
              if (valueType === 'boolean' && value !== true && value !== false && !['true', 'false'].includes(String(value))) {
                throw new Error('Value phải là true/false');
              }
            },
          }),
        ]}
      >
        <Input placeholder="200" style={{ width: 160 }} />
      </Form.Item>
    </Space>
  );
}

function DelayFields({ name }: { name: number }) {
  return (
    <Form.Item
      label="Thời gian chờ (ms)"
      name={[name, 'delay', 'durationMs']}
      rules={[{ required: true, message: 'Nhập thời gian chờ' }]}
    >
      <InputNumber min={100} max={60000} step={100} style={{ width: 160 }} />
    </Form.Item>
  );
}

export function StepFields({ name, type }: Props) {
  if (type === 'http') return <HttpFields name={name} />;
  if (type === 'condition') return <ConditionFields name={name} />;
  return <DelayFields name={name} />;
}
