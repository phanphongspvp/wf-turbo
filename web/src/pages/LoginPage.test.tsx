import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { login, register } from '../api/auth';
import { ApiError } from '../api/client';
import { tokenStore } from '../auth/token';
import type { LoginResponse } from '../api/types';

vi.mock('../api/auth', () => ({
  login: vi.fn(),
  register: vi.fn(),
}));

const user = { id: 'u1', email: 'a@b.com', createdAt: '2026-01-01T00:00:00.000Z' };

function fakeToken(): string {
  const payload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `header.${payload.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.sig`;
}

function result(): LoginResponse {
  return { user, accessToken: fakeToken() };
}

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<div>dashboard page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('LoginPage', () => {
  it('đăng nhập thành công → lưu token và điều hướng', async () => {
    const loginResult = result();
    vi.mocked(login).mockResolvedValue(loginResult);
    const browser = userEvent.setup();
    renderLogin();

    await browser.type(screen.getByLabelText('Email'), 'a@b.com');
    await browser.type(screen.getByLabelText('Mật khẩu'), 'password123');
    await browser.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByText('dashboard page')).toBeTruthy();
    expect(login).toHaveBeenCalledWith({ email: 'a@b.com', password: 'password123' });
    expect(tokenStore.get()).toBe(loginResult.accessToken);
  });

  it('đăng nhập lỗi → hiển thị message backend, giữ nguyên trang', async () => {
    vi.mocked(login).mockRejectedValue(
      new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Email hoặc mật khẩu không đúng.' }),
    );
    const browser = userEvent.setup();
    renderLogin();

    await browser.type(screen.getByLabelText('Email'), 'a@b.com');
    await browser.type(screen.getByLabelText('Mật khẩu'), 'password123');
    await browser.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByText('Email hoặc mật khẩu không đúng.')).toBeTruthy();
    expect(tokenStore.get()).toBeNull();
  });

  it('chuyển sang đăng ký', async () => {
    const browser = userEvent.setup();
    renderLogin();
    await browser.click(screen.getByRole('button', { name: /Chưa có tài khoản/ }));
    expect(register).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Đăng ký' })).toBeTruthy();
  });
});
