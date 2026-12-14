import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './RequireAuth';
import { tokenStore } from './token';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RequireAuth', () => {
  it('chưa đăng nhập → chuyển tới trang login', () => {
    vi.spyOn(tokenStore, 'isValid').mockReturnValue(false);
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>trang đăng nhập</div>} />
          <Route
            path="/dashboard"
            element={
              <RequireAuth>
                <div>nội dung bảo vệ</div>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('trang đăng nhập')).toBeTruthy();
  });

  it('có token hợp lệ → render nội dung', () => {
    vi.spyOn(tokenStore, 'isValid').mockReturnValue(true);
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>trang đăng nhập</div>} />
          <Route
            path="/dashboard"
            element={
              <RequireAuth>
                <div>nội dung bảo vệ</div>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('nội dung bảo vệ')).toBeTruthy();
  });
});
