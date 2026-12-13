import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { tokenStore } from './token';

export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();

  if (!tokenStore.isValid()) {
    return (
      <Navigate
        to="/login"
        state={{ returnTo: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  return <>{children}</>;
}
