import { createContext, useContext, type ReactNode } from 'react';

export interface AdminEmbedValue {
  embedded: boolean;
  onClose?: () => void;
}

const AdminEmbedContext = createContext<AdminEmbedValue>({ embedded: false });

export function AdminEmbedProvider({
  value,
  children,
}: {
  value: AdminEmbedValue;
  children: ReactNode;
}) {
  return <AdminEmbedContext.Provider value={value}>{children}</AdminEmbedContext.Provider>;
}

export function useAdminEmbed() {
  return useContext(AdminEmbedContext);
}
