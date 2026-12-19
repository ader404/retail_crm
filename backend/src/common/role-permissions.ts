const ROLE_PERMISSIONS: Record<string, string[]> = {
  SUPER_ADMIN: ['*'],
  ADMIN: [
    'sales.*', 'customers.*', 'suppliers.*', 'products.*', 'inventory.*', 'expenses.*',
    'reports.*', 'loans.*', 'payments.*', 'users.view', 'users.create', 'users.edit',
    'settings.view', 'settings.edit', 'cheques.*',
  ],
  MANAGER: [
    'sales.*', 'customers.*', 'suppliers.*', 'products.view', 'products.edit',
    'inventory.view', 'reports.*', 'loans.*', 'payments.*', 'expenses.view',
    'expenses.create', 'cheques.*',
  ],
  CASHIER: [
    'sales.create', 'sales.view', 'customers.view', 'customers.edit', 'customers.create',
    'products.view', 'payments.create', 'payments.view', 'cheques.view', 'cheques.create',
  ],
  SALES: [
    'sales.*', 'customers.*', 'products.view', 'payments.create', 'payments.view',
    'reports.view', 'cheques.view',
  ],
  WAREHOUSE: ['products.*', 'inventory.*', 'suppliers.view', 'suppliers.edit', 'reports.view'],
  ACCOUNTANT: [
    'reports.*', 'expenses.*', 'sales.view', 'customers.view', 'suppliers.view',
    'loans.*', 'payments.*', 'cheques.*',
  ],
  REPARATEUR: [
    'sales.view', 'products.view', 'inventory.view', 'reports.view',
  ],
}

export function roleHasPermission(role: string, required: string): boolean {
  const available = ROLE_PERMISSIONS[role] || []
  return available.some((permission) =>
    permission === '*' ||
    permission === required ||
    (permission.endsWith('.*') && required.startsWith(permission.slice(0, -2) + '.')),
  )
}
