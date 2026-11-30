import React from 'react';
import AdminConsole from '../adminConsole/AdminConsole';

export default function AdminLayout({ onLogout }) {
  return <AdminConsole onLogout={onLogout} />;
}
