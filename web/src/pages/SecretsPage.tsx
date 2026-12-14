import { useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createSecret, deleteSecret, listSecrets } from '../api/secrets';
import { ApiError } from '../api/client';
import { formatDateTime } from '../lib/format';

interface SecretForm {
  name: string;
  value: string;
}

export function SecretsPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm<SecretForm>();

  const secrets = useQuery({ queryKey: ['secrets'], queryFn: listSecrets });

  const create = useMutation({
    mutationFn: createSecret,
    onSuccess: async () => {
      message.success('Đã lưu secret.');
      setOpen(false);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['secrets'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : 'Không lưu được secret.'),
  });

  const remove = useMutation({
    mutationFn: deleteSecret,
    onSuccess: async () => {
      message.success('Đã xóa secret.');
      await queryClient.invalidateQueries({ queryKey: ['secrets'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : 'Không xóa được secret.'),
  });

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Secrets
        </Typography.Title>
        <Button type="primary" onClick={() => setOpen(true)}>
          Thêm secret
        </Button>
      </Space>

      <Alert
        type="info"
        message="Dùng trong header HTTP với cú pháp ${secret:name}. Giá trị secret không bao giờ được hiển thị lại."
      />

      {secrets.error ? (
        <Alert
          type="error"
          message={secrets.error instanceof ApiError ? secrets.error.message : 'Không tải được secrets.'}
        />
      ) : null}

      <Table
        rowKey="id"
        loading={secrets.isLoading}
        dataSource={secrets.data?.data ?? []}
        pagination={false}
        columns={[
          { title: 'Tên', dataIndex: 'name', render: (name: string) => <Typography.Text code>{name}</Typography.Text> },
          {
            title: 'Ngày tạo',
            dataIndex: 'createdAt',
            render: (value: string) => formatDateTime(value),
          },
          {
            title: '',
            key: 'actions',
            width: 120,
            render: (_: unknown, row: { name: string }) => (
              <Popconfirm
                title={`Xóa secret "${row.name}"?`}
                okText="Xóa"
                cancelText="Hủy"
                onConfirm={() => remove.mutate(row.name)}
              >
                <Button danger size="small" loading={remove.isPending}>
                  Xóa
                </Button>
              </Popconfirm>
            ),
          },
        ]}
      />

      <Modal
        title="Thêm secret"
        open={open}
        okText="Lưu"
        cancelText="Hủy"
        confirmLoading={create.isPending}
        onOk={() => form.submit()}
        onCancel={() => setOpen(false)}
        destroyOnClose
      >
        <Form<SecretForm> form={form} layout="vertical" onFinish={(values) => create.mutate(values)}>
          <Form.Item
            label="Tên"
            name="name"
            rules={[
              { required: true, message: 'Nhập tên secret' },
              { pattern: /^[a-zA-Z0-9_-]+$/, message: 'Chỉ chữ, số, _ hoặc -' },
              { max: 80 },
            ]}
          >
            <Input placeholder="github_token" />
          </Form.Item>
          <Form.Item
            label="Giá trị"
            name="value"
            rules={[{ required: true, message: 'Nhập giá trị secret' }]}
          >
            <Input.Password placeholder="ghp_..." />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
