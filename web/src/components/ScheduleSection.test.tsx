import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ScheduleSection } from './ScheduleSection';
import { createSchedule, deleteSchedule, listSchedules, updateSchedule } from '../api/schedules';
import { getMe, updateTimezone } from '../api/me';
import { ApiError } from '../api/client';
import type { Schedule } from '../api/types';

vi.mock('../api/schedules', () => ({
  listSchedules: vi.fn(),
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  deleteSchedule: vi.fn(),
}));

vi.mock('../api/me', () => ({
  getMe: vi.fn(),
  updateTimezone: vi.fn(),
}));

const existing: Schedule = {
  id: 's1',
  workflowId: 'wf-1',
  cronExpr: '0 8 * * *',
  timezone: 'Asia/Ho_Chi_Minh',
  misfirePolicy: 'RUN_ONCE',
  isActive: true,
  nextRunAt: '2026-12-21T01:00:00.000Z',
  lastRunAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

beforeEach(() => {
  vi.mocked(listSchedules).mockResolvedValue({ data: [existing] });
  vi.mocked(getMe).mockResolvedValue({ id: 'u1', email: 'a@b.com', timezone: 'UTC' });
  vi.mocked(createSchedule).mockResolvedValue({
    ...existing,
    id: 's2',
    cronExpr: '*/5 * * * *',
    timezone: 'UTC',
  });
  vi.mocked(updateSchedule).mockResolvedValue(existing);
  vi.mocked(deleteSchedule).mockResolvedValue(undefined);
  vi.mocked(updateTimezone).mockResolvedValue({ id: 'u1', email: 'a@b.com', timezone: 'Asia/Ho_Chi_Minh' });
});

afterEach(() => {
  vi.clearAllMocks();
});

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <AntApp>
      <QueryClientProvider client={client}>
        <ScheduleSection workflowId="wf-1" />
      </QueryClientProvider>
    </AntApp>,
  );
}

describe('ScheduleSection', () => {
  it('hiển thị danh sách lịch của workflow', async () => {
    renderSection();

    expect(await screen.findByText('0 8 * * *')).toBeTruthy();
    expect(screen.getByText('Chạy bù 1 lần (RUN_ONCE)')).toBeTruthy();
    expect(screen.getByText('Asia/Ho_Chi_Minh')).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: 'Bật lịch 0 8 * * *' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(listSchedules).toHaveBeenCalledWith('wf-1');
  });

  it('tạo lịch mới bằng form chọn tần suất, mặc định misfirePolicy RUN_ONCE', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    await browser.click(await screen.findByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Mỗi N phút'));
    expect(screen.getByText('Mỗi 5 phút')).toBeTruthy();
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createSchedule).toHaveBeenCalledWith('wf-1', {
        cronExpr: '*/5 * * * *',
        misfirePolicy: 'RUN_ONCE',
      });
    });
  });

  it('tạo lịch hằng ngày lúc 08:00 mặc định', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    expect(screen.getByText('Hằng ngày lúc 08:00')).toBeTruthy();
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createSchedule).toHaveBeenCalledWith('wf-1', {
        cronExpr: '0 8 * * *',
        misfirePolicy: 'RUN_ONCE',
      });
    });
  });

  it('hiển thị lỗi backend khi tạo lịch thất bại và giữ modal', async () => {
    vi.mocked(createSchedule).mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        details: [{ field: 'cronExpr', reason: 'Cron phải đúng 5 trường và hợp lệ' }],
      }),
    );
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    expect(
      await screen.findByText('Dữ liệu đầu vào không hợp lệ. Cron phải đúng 5 trường và hợp lệ'),
    ).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Kiểu lặp' })).toBeTruthy();

    await browser.click(screen.getByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Mỗi N phút'));
    await waitFor(() => {
      expect(
        screen.queryByText('Dữ liệu đầu vào không hợp lệ. Cron phải đúng 5 trường và hợp lệ'),
      ).toBeNull();
    });
  });

  it('sửa lịch gửi PATCH chỉ trường đã đổi', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Sửa lịch 0 8 * * *' }));
    const hour = await screen.findByLabelText('Giờ');
    expect((hour as HTMLInputElement).value).toBe('8');
    await browser.clear(hour);
    await browser.type(hour, '9');
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(updateSchedule).toHaveBeenCalledWith('s1', { cronExpr: '0 9 * * *' });
    });
  });

  it('chế độ Nâng cao cho nhập cron tay', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    await browser.click(await screen.findByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Nâng cao (nhập cron)'));
    const input = await screen.findByLabelText('Cron (5 trường)');
    expect((input as HTMLInputElement).value).toBe('0 8 * * *');
    await browser.clear(input);
    await browser.type(input, '0 9 * * 1-5');
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createSchedule).toHaveBeenCalledWith('wf-1', {
        cronExpr: '0 9 * * 1-5',
        misfirePolicy: 'RUN_ONCE',
      });
    });
  });

  it('sửa lịch có cron phức tạp tự mở chế độ Nâng cao', async () => {
    vi.mocked(listSchedules).mockResolvedValue({
      data: [{ ...existing, cronExpr: '15,45 * * * *' }],
    });
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('15,45 * * * *');

    await browser.click(screen.getByRole('button', { name: 'Sửa lịch 15,45 * * * *' }));
    const input = await screen.findByLabelText('Cron (5 trường)');
    expect((input as HTMLInputElement).value).toBe('15,45 * * * *');
  });

  it('đổi mode qua lại không ghi đè cron tùy chỉnh đã nhập', async () => {
    vi.mocked(listSchedules).mockResolvedValue({
      data: [{ ...existing, cronExpr: '0 9 * * 1-5' }],
    });
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 9 * * 1-5');

    await browser.click(screen.getByRole('button', { name: 'Sửa lịch 0 9 * * 1-5' }));
    expect((await screen.findByLabelText('Cron (5 trường)') as HTMLInputElement).value).toBe(
      '0 9 * * 1-5',
    );
    await browser.click(screen.getByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Hằng ngày'));
    await browser.click(screen.getByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Nâng cao (nhập cron)'));
    expect((await screen.findByLabelText('Cron (5 trường)') as HTMLInputElement).value).toBe(
      '0 9 * * 1-5',
    );
  });

  it('cron tương đương sau chuẩn hóa không làm nút Lưu bật', async () => {
    vi.mocked(listSchedules).mockResolvedValue({
      data: [{ ...existing, cronExpr: '*/1 * * * *' }],
    });
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('*/1 * * * *');

    await browser.click(screen.getByRole('button', { name: 'Sửa lịch */1 * * * *' }));
    const saveButton = await screen.findByRole('button', { name: 'Lưu' });
    expect(saveButton.hasAttribute('disabled')).toBe(true);
  });

  it.each([
    ['Mỗi giờ', 'Mỗi giờ vào phút 0', '0 * * * *'],
    ['Mỗi N giờ', 'Mỗi 2 giờ vào phút 0', '0 */2 * * *'],
    ['Hằng tháng', 'Hằng tháng vào ngày 1 lúc 08:00', '0 8 1 * *'],
  ])('tạo lịch kiểu %s', async (modeLabel, preview, expectedCron) => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    await browser.click(await screen.findByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle(modeLabel));
    expect(screen.getByText(preview)).toBeTruthy();
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createSchedule).toHaveBeenCalledWith('wf-1', {
        cronExpr: expectedCron,
        misfirePolicy: 'RUN_ONCE',
      });
    });
  });

  it('tạo lịch hằng tuần chọn thêm Chủ nhật', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Thêm lịch' }));
    await browser.click(await screen.findByRole('combobox', { name: 'Kiểu lặp' }));
    await browser.click(await screen.findByTitle('Hằng tuần'));
    await browser.click(screen.getByRole('combobox', { name: 'Thứ trong tuần' }));
    await browser.click(await screen.findByTitle('Chủ nhật'));
    expect(screen.getByText('Hằng tuần vào CN, T2 lúc 08:00')).toBeTruthy();
    await browser.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createSchedule).toHaveBeenCalledWith('wf-1', {
        cronExpr: '0 8 * * 0,1',
        misfirePolicy: 'RUN_ONCE',
      });
    });
  });

  it('bật/tắt lịch gửi isActive đảo trạng thái hiện tại', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('switch', { name: 'Bật lịch 0 8 * * *' }));

    await waitFor(() => {
      expect(updateSchedule).toHaveBeenCalledWith('s1', { isActive: false });
    });
  });

  it('xoá lịch sau khi xác nhận', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Xóa lịch 0 8 * * *' }));
    expect(deleteSchedule).not.toHaveBeenCalled();
    await browser.click(await screen.findByRole('button', { name: 'Xoá lịch' }));

    await waitFor(() => {
      expect(deleteSchedule).toHaveBeenCalledWith('s1');
    });
  });

  it('sửa lịch không đổi gì thì không cho lưu', async () => {
    const browser = userEvent.setup();
    renderSection();
    await screen.findByText('0 8 * * *');

    await browser.click(screen.getByRole('button', { name: 'Sửa lịch 0 8 * * *' }));
    const saveButton = await screen.findByRole('button', { name: 'Lưu' });
    expect(saveButton.hasAttribute('disabled')).toBe(true);
    const hour = await screen.findByLabelText('Giờ');
    await browser.clear(hour);
    await browser.type(hour, '9');
    expect(screen.getByRole('button', { name: 'Lưu' }).hasAttribute('disabled')).toBe(false);
    await browser.clear(hour);
    await browser.type(hour, '8');
    expect(screen.getByRole('button', { name: 'Lưu' }).hasAttribute('disabled')).toBe(true);
    expect(updateSchedule).not.toHaveBeenCalled();
  });

  it('hiển thị lỗi khi không tải được timezone tài khoản', async () => {
    vi.mocked(getMe).mockRejectedValue(
      new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' }),
    );
    renderSection();

    expect(await screen.findByText('Lỗi máy chủ.')).toBeTruthy();
  });

  it('đổi timezone tài khoản qua select IANA', async () => {
    const browser = userEvent.setup();
    renderSection();
    const select = await screen.findByRole('combobox', { name: 'Timezone tài khoản' });
    expect(screen.getByTitle('UTC')).toBeTruthy();

    await browser.click(select);
    await browser.type(select, 'Asia/Tokyo');
    await browser.click(await screen.findByTitle('Asia/Tokyo'));
    await browser.click(screen.getByRole('button', { name: 'Lưu timezone' }));

    await waitFor(() => {
      expect(updateTimezone).toHaveBeenCalledWith('Asia/Tokyo');
    });
  });
});
