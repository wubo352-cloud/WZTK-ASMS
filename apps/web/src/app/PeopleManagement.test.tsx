import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  PersonnelOptionsResponse,
  PersonnelRecord,
} from '@wztk/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { PeopleManagement } from './PeopleManagement';

const api = vi.hoisted(() => ({
  fetchPersonnel: vi.fn(),
  fetchPersonnelOptions: vi.fn(),
  createPersonnel: vi.fn(),
  updatePersonnel: vi.fn(),
}));

vi.mock('../shared/api/people-api', () => api);

const engineer: PersonnelRecord = {
  id: 'fixture-pc',
  display_name: '虚构 PC 工程师',
  login_name: 'fixture.pc',
  employee_no: 'FAKE-PC-001',
  position_code: 'PC_ENGINEER',
  department_code: 'PC',
  role_code: 'ENGINEER',
  project_scope: 'ASSIGNED',
  report_scope: 'SELF',
  permission_codes: null,
  status: 'ACTIVE',
  version: 1,
};

beforeEach(() => {
  vi.resetAllMocks();
  api.fetchPersonnelOptions.mockResolvedValue({
    role_permissions: {
      EXECUTIVE_VIEWER: [
        'project.read',
        'daily-report.read',
        'daily-report.export',
      ],
      AFTER_SALES_SUPERVISOR: ['project.read', 'project.manage'],
      PROJECT_MANAGER: ['project.read', 'project.manage'],
      ENGINEER: ['project.read', 'daily-report.read', 'daily-report.create'],
    },
  } satisfies PersonnelOptionsResponse['data']);
});

afterEach(cleanup);

it('creates an engineer with per-person data scope and explicit permission restrictions', async () => {
  const user = userEvent.setup();
  api.fetchPersonnel.mockResolvedValue([]);
  api.createPersonnel.mockResolvedValue({
    ...engineer,
    permission_codes: ['project.read', 'daily-report.read'],
  });
  render(<PeopleManagement />);

  await screen.findByRole('searchbox', { name: '搜索人员' });
  await user.click(screen.getByRole('button', { name: '添加人员' }));
  const editor = within(screen.getByRole('region', { name: '添加公司人员' }));
  const password = 'fixture-pass-42';
  fireEvent.change(editor.getByLabelText('姓名'), {
    target: { value: engineer.display_name },
  });
  fireEvent.change(editor.getByLabelText('工号'), {
    target: { value: engineer.employee_no },
  });
  fireEvent.change(editor.getByLabelText('登录名'), {
    target: { value: engineer.login_name },
  });
  fireEvent.change(editor.getByLabelText('初始密码'), {
    target: { value: password },
  });
  await user.selectOptions(editor.getByLabelText('职位'), 'PC_ENGINEER');
  expect(editor.getByLabelText('部门')).toHaveValue('PC');
  expect(editor.getByLabelText('日报和 KPI 导出范围')).toHaveValue('SELF');

  await user.click(
    editor.getByRole('checkbox', { name: '自定义角色内的功能权限' }),
  );
  await user.click(editor.getByRole('checkbox', { name: '提交日报' }));
  await user.click(editor.getByRole('button', { name: '保存人员及权限' }));

  expect(api.createPersonnel).toHaveBeenCalledWith(
    expect.objectContaining({
      display_name: engineer.display_name,
      role_code: 'ENGINEER',
      department_code: 'PC',
      project_scope: 'ASSIGNED',
      report_scope: 'SELF',
      permission_codes: ['project.read', 'daily-report.read'],
      password,
    }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    `已保存 ${engineer.display_name}`,
  );
});

it('keeps the protected administrator out of editing and omits the password on ordinary updates', async () => {
  const user = userEvent.setup();
  const admin: PersonnelRecord = {
    ...engineer,
    id: 'fixture-admin',
    display_name: '虚构管理员',
    employee_no: 'FAKE-ADMIN-001',
    login_name: 'fixture.admin',
    role_code: 'SYSTEM_ADMIN',
  };
  api.fetchPersonnel.mockResolvedValue([admin, engineer]);
  api.updatePersonnel.mockResolvedValue({
    ...engineer,
    status: 'DISABLED',
    version: 2,
  });
  render(<PeopleManagement />);

  const editEngineer = await screen.findByRole('button', {
    name: `编辑 ${engineer.display_name}`,
  });
  expect(
    screen.queryByRole('button', { name: `编辑 ${admin.display_name}` }),
  ).not.toBeInTheDocument();
  await user.click(editEngineer);
  const editor = within(
    screen.getByRole('region', { name: `编辑 ${engineer.display_name}` }),
  );
  await user.selectOptions(editor.getByLabelText('账号状态'), 'DISABLED');
  await user.click(editor.getByRole('button', { name: '保存人员及权限' }));

  expect(api.updatePersonnel).toHaveBeenCalledWith(
    engineer.id,
    expect.objectContaining({
      status: 'DISABLED',
      version: 1,
      permission_codes: null,
    }),
  );
  expect(api.updatePersonnel.mock.lastCall?.[1]).not.toHaveProperty('password');
});
