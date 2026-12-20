import { useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Input,
  InputNumber,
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
import {
  buildCron,
  defaultCronDraft,
  describeCron,
  parseCron,
} from '../lib/cron-builder';
import type { CronDraft, CronMode } from '../lib/cron-builder';
import { formatDateTime } from '../lib/format';

const misfireOptions = [
  { value: 'RUN_ONCE', label: 'Chạy bù 1 lần (RUN_ONCE)' },
  { value: 'SKIP', label: 'Bỏ qua (SKIP)' },
] satisfies { value: MisfirePolicy; label: string }[];

const modeOptions = [
  { value: 'minutes', label: 'Mỗi N phút' },
  { value: 'hourly', label: 'Mỗi giờ' },
  { value: 'hours', label: 'Mỗi N giờ' },
  { value: 'daily', label: 'Hằng ngày' },
  { value: 'weekly', label: 'Hằng tuần' },
  { value: 'monthly', label: 'Hằng tháng' },
  { value: 'advanced', label: 'Nâng cao (nhập cron)' },
] satisfies { value: CronMode; label: string }[];

const weekdayOptions = [
  { value: 1, label: 'Thứ 2' },
  { value: 2, label: 'Thứ 3' },
  { value: 3, label: 'Thứ 4' },
  { value: 4, label: 'Thứ 5' },
  { value: 5, label: 'Thứ 6' },
  { value: 6, label: 'Thứ 7' },
  { value: 0, label: 'Chủ nhật' },
];

const ianaTimezones =
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

function cronEqual(a: string, b: string): boolean {
  return a === b || a === buildCron(parseCron(b));
}

function misfireLabel(value: MisfirePolicy): string {
  return misfireOptions.find((option) => option.value === value)?.label ?? value;
}

function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (!error.details?.length) return error.message;
  return `${error.message} ${error.details.map((detail) => detail.reason).join('; ')}`;
}

function timezoneOptions(current: string) {
  const zones = ianaTimezones.includes(current) ? ianaTimezones : [current, ...ianaTimezones];
  return zones.map((zone) => ({ value: zone, label: zone }));
}

function clampInt(value: number | null, fallback: number, min: number, max: number): number {
  if (value === null || Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

function NumberField({ label, value, min, max, onChange }: NumberFieldProps) {
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
      <Typography.Text>{label}</Typography.Text>
      <InputNumber
        aria-label={label}
        min={min}
        max={max}
        precision={0}
        value={value}
        onChange={(next) => onChange(clampInt(next, value, min, max))}
        style={{ width: 120 }}
      />
    </div>
  );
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
  onDirty: () => void;
  onSubmit: (values: ScheduleFormValues) => void;
}

function ScheduleModal({
  editing,
  accountTimezone,
  saving,
  error,
  onCancel,
  onDirty,
  onSubmit,
}: ScheduleModalProps) {
  const [draft, setDraft] = useState<CronDraft>(() =>
    editing ? parseCron(editing.cronExpr) : defaultCronDraft,
  );
  const [advancedTouched, setAdvancedTouched] = useState(
    () => editing !== null && parseCron(editing.cronExpr).mode === 'advanced',
  );
  const [misfirePolicy, setMisfirePolicy] = useState<MisfirePolicy>(
    editing ? editing.misfirePolicy : 'RUN_ONCE',
  );
  const [formError, setFormError] = useState<string | null>(null);

  const cronExpr = draft.mode === 'advanced' ? draft.advanced.trim() : buildCron(draft);
  const unchanged =
    editing !== null &&
    cronEqual(cronExpr, editing.cronExpr) &&
    misfirePolicy === editing.misfirePolicy;

  function update(patch: Partial<CronDraft>) {
    setFormError(null);
    onDirty();
    setDraft((prev) => ({ ...prev, ...patch }));
  }

  function changeMode(mode: CronMode) {
    setFormError(null);
    onDirty();
    setDraft((prev) => ({
      ...prev,
      mode,
      ...(mode === 'advanced' && prev.mode !== 'advanced' && !advancedTouched
        ? { advanced: buildCron(prev) || prev.advanced }
        : {}),
    }));
  }

  function submit() {
    if (draft.mode === 'weekly' && draft.weekdays.length === 0) {
      setFormError('Chọn ít nhất một thứ trong tuần.');
      return;
    }
    if (!cronExpr) {
      setFormError(
        draft.mode === 'advanced' ? 'Nhập cron expression.' : 'Chưa tạo được cron hợp lệ.',
      );
      return;
    }
    setFormError(null);
    onSubmit({ cronExpr, misfirePolicy });
  }

  const shownError = formError ?? (error ? errorMessage(error, 'Không lưu được lịch.') : null);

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
      onOk={submit}
      onCancel={onCancel}
    >
      {shownError ? (
        <Alert type="error" showIcon message={shownError} style={{ marginBottom: 12 }} />
      ) : null}
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <div>
          <Typography.Text strong>Kiểu lặp</Typography.Text>
          <div style={{ marginTop: 4 }}>
            <Select
              aria-label="Kiểu lặp"
              value={draft.mode}
              onChange={changeMode}
              options={modeOptions}
              style={{ width: '100%' }}
            />
          </div>
        </div>

        <Space wrap align="end">
          {draft.mode === 'minutes' ? (
            <NumberField
              label="Số phút"
              value={draft.minutesInterval}
              min={1}
              max={59}
              onChange={(value) => update({ minutesInterval: value })}
            />
          ) : null}
          {draft.mode === 'hourly' ? (
            <NumberField
              label="Phút"
              value={draft.minute}
              min={0}
              max={59}
              onChange={(value) => update({ minute: value })}
            />
          ) : null}
          {draft.mode === 'hours' ? (
            <>
              <NumberField
                label="Số giờ"
                value={draft.hoursInterval}
                min={1}
                max={23}
                onChange={(value) => update({ hoursInterval: value })}
              />
              <NumberField
                label="Phút"
                value={draft.minute}
                min={0}
                max={59}
                onChange={(value) => update({ minute: value })}
              />
            </>
          ) : null}
          {draft.mode === 'daily' ? (
            <>
              <NumberField
                label="Giờ"
                value={draft.hour}
                min={0}
                max={23}
                onChange={(value) => update({ hour: value })}
              />
              <NumberField
                label="Phút"
                value={draft.minute}
                min={0}
                max={59}
                onChange={(value) => update({ minute: value })}
              />
            </>
          ) : null}
          {draft.mode === 'weekly' ? (
            <>
              <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
                <Typography.Text>Thứ trong tuần</Typography.Text>
                <Select
                  mode="multiple"
                  aria-label="Thứ trong tuần"
                  value={draft.weekdays}
                  onChange={(values) => update({ weekdays: values })}
                  options={weekdayOptions}
                  style={{ minWidth: 260 }}
                  placeholder="Chọn thứ"
                />
              </div>
              <NumberField
                label="Giờ"
                value={draft.hour}
                min={0}
                max={23}
                onChange={(value) => update({ hour: value })}
              />
              <NumberField
                label="Phút"
                value={draft.minute}
                min={0}
                max={59}
                onChange={(value) => update({ minute: value })}
              />
            </>
          ) : null}
          {draft.mode === 'monthly' ? (
            <>
              <NumberField
                label="Ngày trong tháng"
                value={draft.dayOfMonth}
                min={1}
                max={31}
                onChange={(value) => update({ dayOfMonth: value })}
              />
              <NumberField
                label="Giờ"
                value={draft.hour}
                min={0}
                max={23}
                onChange={(value) => update({ hour: value })}
              />
              <NumberField
                label="Phút"
                value={draft.minute}
                min={0}
                max={59}
                onChange={(value) => update({ minute: value })}
              />
            </>
          ) : null}
          {draft.mode === 'advanced' ? (
            <div style={{ width: '100%' }}>
              <Typography.Text>Cron (5 trường)</Typography.Text>
              <Input
                aria-label="Cron (5 trường)"
                value={draft.advanced}
                onChange={(event) => {
                  setAdvancedTouched(true);
                  update({ advanced: event.target.value });
                }}
                placeholder="0 8 * * *"
                style={{ marginTop: 4 }}
              />
            </div>
          ) : null}
        </Space>

        <div>
          <Typography.Text strong>Khi lỡ lịch</Typography.Text>
          <div style={{ marginTop: 4 }}>
            <Select
              aria-label="Khi lỡ lịch"
              value={misfirePolicy}
              onChange={(value) => {
                setMisfirePolicy(value);
                onDirty();
              }}
              options={misfireOptions}
              style={{ width: '100%' }}
            />
          </div>
        </div>

        <Typography.Text type="secondary">
          <span>{describeCron(draft)}</span> —{' '}
          <Typography.Text code>{cronExpr || '—'}</Typography.Text>
        </Typography.Text>
        <Typography.Text type="secondary">
          {editing
            ? `Lịch giữ timezone ${editing.timezone}; đổi timezone tài khoản không ảnh hưởng lịch đã tạo.`
            : accountTimezone
              ? `Lịch mới dùng timezone tài khoản hiện tại (${accountTimezone}).`
              : 'Chưa tải được timezone tài khoản; lịch mới vẫn dùng timezone lưu trên server.'}
        </Typography.Text>
      </Space>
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
      if (!cronEqual(values.cronExpr, editing.cronExpr)) input.cronExpr = values.cronExpr;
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
                  <Button size="small" danger aria-label={`Xóa lịch ${row.cronExpr}`}>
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
          onDirty={() => {
            if (!save.isPending) save.reset();
          }}
          onSubmit={(values) => save.mutate(values)}
        />
      ) : null}
    </Card>
  );
}
