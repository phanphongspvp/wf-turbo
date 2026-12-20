import { useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { createSchedule, deleteSchedule, listSchedules, updateSchedule } from '../api/schedules';
import { getMe, updateTimezone } from '../api/me';
import type { MisfirePolicy, Schedule, UpdateScheduleInput } from '../api/types';
import { formatDateTime } from '../lib/format';

const misfireOptions = [
  { value: 'RUN_ONCE', label: 'Chạy bù 1 lần (RUN_ONCE)' },
  { value: 'SKIP', label: 'Bỏ qua (SKIP)' },
] satisfies { value: MisfirePolicy; label: string }[];

function misfireLabel(value: MisfirePolicy): string {
  return misfireOptions.find((option) => option.value === value)?.label ?? value;
}

function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (!error.details?.length) return error.message;
  return `${error.message} ${error.details.map((detail) => detail.reason).join('; ')}`;
}

const ianaTimezones =
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

function timezoneOptions(current: string) {
  const zones = ianaTimezones.includes(current) ? ianaTimezones : [current, ...ianaTimezones];
  return zones.map((zone) => ({ value: zone, label: zone }));
}

interface ScheduleFormValues {
  cronExpr: string;
  misfirePolicy: MisfirePolicy;
}

interface ScheduleModalProps {
  editing: Schedule | null;
  accountTimezone?: string;
  saving: boolean;
  error: Error | null;
  onCancel: () => void;
  onSubmit: (values: ScheduleFormValues) => void;
}

function ScheduleModal({
  editing,
  accountTimezone,
  saving,
  error,
  onCancel,
  onSubmit,
}: ScheduleModalProps) {
  const [form] = Form.useForm<ScheduleFormValues>();
  const cronExpr = Form.useWatch('cronExpr', form) ?? (editing ? editing.cronExpr : '');
  const misfirePolicy =
    Form.useWatch('misfirePolicy', form) ?? (editing ? editing.misfirePolicy : 'RUN_ONCE');
  const unchanged =
    editing !== null && cronExpr === editing.cronExpr && misfirePolicy === editing.misfirePolicy;
  return (
    <Modal
      open
      title={editing ? 'Sửa lịch' : 'Thêm lịch'}
      okText="Lưu"
      cancelText="Hủy"
      confirmLoading={saving}
      okButtonProps={{ disabled: unchanged }}
      cancelButtonProps={{ disabled: saving }}
      closable={!saving}
      maskClosable={!saving}
      keyboard={!saving}
      onOk={() => form.submit()}
      onCancel={onCancel}
    >
      {error ? (
        <Alert
          type="error"
          showIcon
          message={errorMessage(error, 'Không lưu được lịch.')}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <Form<ScheduleFormValues>
        form={form}
        layout="vertical"
        initialValues={
          editing
            ? { cronExpr: editing.cronExpr, misfirePolicy: editing.misfirePolicy }
            : { cronExpr: '', misfirePolicy: 'RUN_ONCE' }
        }
        onFinish={onSubmit}
      >
        <Form.Item
          label="Cron (5 trường)"
          name="cronExpr"
          rules={[{ required: true, whitespace: true, message: 'Nhập cron expression' }]}
        >
          <Input placeholder="*/5 * * * *" />
        </Form.Item>
        <Form.Item label="Khi lỡ lịch" name="misfirePolicy">
          <Select options={misfireOptions} />
        </Form.Item>
      </Form>
      <Typography.Text type="secondary">
        {editing
          ? `Lịch giữ timezone ${editing.timezone}; đổi timezone tài khoản không ảnh hưởng lịch đã tạo.`
          : accountTimezone
            ? `Lịch mới dùng timezone tài khoản hiện tại (${accountTimezone}).`
            : 'Chưa tải được timezone tài khoản; lịch mới vẫn dùng timezone lưu trên server.'}
      </Typography.Text>
    </Modal>
  );
}

function TimezoneSetting({ current }: { current: string }) {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(current);
  const update = useMutation({
    mutationFn: () => updateTimezone(value.trim()),
    onSuccess: async () => {
      message.success('Đã đổi timezone tài khoản.');
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });

  return (
    <Space direction="vertical" size={4} style={{ width: '100%', marginBottom: 12 }}>
      <Space wrap>
        <Typography.Text strong>Timezone tài khoản:</Typography.Text>
        <Select
          aria-label="Timezone tài khoản"
          showSearch
          optionFilterProp="label"
          value={value}
          onChange={setValue}
          options={timezoneOptions(current)}
          style={{ width: 240 }}
          placeholder="Asia/Ho_Chi_Minh"
        />
        <Button loading={update.isPending} onClick={() => update.mutate()}>
          Lưu timezone
        </Button>
      </Space>
      <Typography.Text type="secondary">
        Dùng cho lịch tạo mới; lịch đã tạo giữ timezone lúc tạo.
      </Typography.Text>
      {update.error ? (
        <Alert
          type="error"
          showIcon
          message={errorMessage(update.error, 'Không đổi được timezone.')}
        />
      ) : null}
    </Space>
  );
}

export function ScheduleSection({ workflowId }: { workflowId: string }) {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);

  const schedules = useQuery({
    queryKey: ['schedules', workflowId],
    queryFn: () => listSchedules(workflowId),
  });
  const me = useQuery({ queryKey: ['me'], queryFn: getMe });

  const invalidateSchedules = () =>
    queryClient.invalidateQueries({ queryKey: ['schedules', workflowId] });

  const save = useMutation({
    mutationFn: (values: ScheduleFormValues) => {
      if (!editing) return createSchedule(workflowId, values);
      const input: UpdateScheduleInput = {};
      if (values.cronExpr !== editing.cronExpr) input.cronExpr = values.cronExpr;
      if (values.misfirePolicy !== editing.misfirePolicy) input.misfirePolicy = values.misfirePolicy;
      return updateSchedule(editing.id, input);
    },
    onSuccess: async () => {
      message.success(editing ? 'Đã cập nhật lịch.' : 'Đã tạo lịch.');
      setOpen(false);
      setEditing(null);
      await invalidateSchedules();
    },
  });

  const toggle = useMutation({
    mutationFn: (schedule: Schedule) =>
      updateSchedule(schedule.id, { isActive: !schedule.isActive }),
    onSuccess: async () => {
      message.success('Đã cập nhật trạng thái lịch.');
      await invalidateSchedules();
    },
    onError: (error) => message.error(errorMessage(error, 'Không cập nhật được lịch.')),
  });

  const remove = useMutation({
    mutationFn: (scheduleId: string) => deleteSchedule(scheduleId),
    onSuccess: async () => {
      message.success('Đã xóa lịch.');
      await invalidateSchedules();
    },
    onError: (error) => message.error(errorMessage(error, 'Không xóa được lịch.')),
  });

  const openCreate = () => {
    save.reset();
    setEditing(null);
    setOpen(true);
  };

  const openEdit = (schedule: Schedule) => {
    save.reset();
    setEditing(schedule);
    setOpen(true);
  };

  const closeModal = () => {
    if (save.isPending) return;
    save.reset();
    setOpen(false);
    setEditing(null);
  };

  return (
    <Card
      size="small"
      title="Lịch chạy (cron)"
      extra={
        <Button type="primary" onClick={openCreate}>
          Thêm lịch
        </Button>
      }
    >
      {me.error ? (
        <Alert
          type="error"
          showIcon
          message={errorMessage(me.error, 'Không tải được timezone tài khoản.')}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      {me.data ? <TimezoneSetting key={me.data.timezone} current={me.data.timezone} /> : null}
      {schedules.error ? (
        <Alert
          type="error"
          showIcon
          message={errorMessage(schedules.error, 'Không tải được lịch.')}
        />
      ) : null}
      <Table<Schedule>
        rowKey="id"
        size="small"
        loading={schedules.isLoading}
        dataSource={schedules.data?.data ?? []}
        pagination={false}
        columns={[
          {
            title: 'Cron',
            dataIndex: 'cronExpr',
            render: (value: string) => <Typography.Text code>{value}</Typography.Text>,
          },
          { title: 'Timezone', dataIndex: 'timezone' },
          {
            title: 'Khi lỡ lịch',
            dataIndex: 'misfirePolicy',
            render: (value: MisfirePolicy) => misfireLabel(value),
          },
          {
            title: 'Bật',
            dataIndex: 'isActive',
            render: (_: unknown, row: Schedule) => (
              <Switch
                aria-label={`Bật lịch ${row.cronExpr}`}
                checked={row.isActive}
                loading={toggle.isPending && toggle.variables?.id === row.id}
                onChange={() => toggle.mutate(row)}
              />
            ),
          },
          {
            title: 'Lần chạy kế tiếp',
            dataIndex: 'nextRunAt',
            render: (value: string) => formatDateTime(value),
          },
          {
            title: 'Lần chạy gần nhất',
            dataIndex: 'lastRunAt',
            render: (value: string | null) => formatDateTime(value),
          },
          {
            title: '',
            key: 'actions',
            render: (_: unknown, row: Schedule) => (
              <Space>
                <Button
                  size="small"
                  aria-label={`Sửa lịch ${row.cronExpr}`}
                  onClick={() => openEdit(row)}
                >
                  Sửa
                </Button>
                <Popconfirm
                  title={`Xoá lịch "${row.cronExpr}"?`}
                  okText="Xoá lịch"
                  cancelText="Hủy"
                  onConfirm={() => remove.mutate(row.id)}
                >
                  <Button
                    size="small"
                    danger
                    aria-label={`Xóa lịch ${row.cronExpr}`}
                  >
                    Xóa
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {open ? (
        <ScheduleModal
          editing={editing}
          accountTimezone={me.data?.timezone}
          saving={save.isPending}
          error={save.error}
          onCancel={closeModal}
          onSubmit={(values) => save.mutate(values)}
        />
      ) : null}
    </Card>
  );
}
