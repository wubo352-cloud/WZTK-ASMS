let database;
const LOCAL_PASSWORD = 'ChangeMeLocalOnly!2026';

const ids = {
  roles: {
    SYSTEM_ADMIN: '10000000-0000-4000-8000-000000000001',
    EXECUTIVE_VIEWER: '10000000-0000-4000-8000-000000000002',
    AFTER_SALES_SUPERVISOR: '10000000-0000-4000-8000-000000000003',
    PROJECT_MANAGER: '10000000-0000-4000-8000-000000000004',
    ENGINEER: '10000000-0000-4000-8000-000000000005',
  },
  users: {
    admin: '20000000-0000-4000-8000-000000000001',
    executive: '20000000-0000-4000-8000-000000000002',
    supervisor: '20000000-0000-4000-8000-000000000003',
    manager: '20000000-0000-4000-8000-000000000004',
    engineer: '20000000-0000-4000-8000-000000000005',
  },
  customers: {
    alpha: '30000000-0000-4000-8000-000000000001',
    beta: '30000000-0000-4000-8000-000000000002',
  },
  projects: {
    line: '40000000-0000-4000-8000-000000000001',
    vision: '40000000-0000-4000-8000-000000000002',
  },
  stages: {
    lineInstall: '50000000-0000-4000-8000-000000000001',
    lineTrial: '50000000-0000-4000-8000-000000000002',
    visionInstall: '50000000-0000-4000-8000-000000000003',
  },
};

const permissionsByRole = {
  SYSTEM_ADMIN: [
    'project.read',
    'project.manage',
    'project-member.read',
    'project-member.manage',
    'daily-report.read',
    'daily-report.create',
    'daily-report.manage',
    'issue.read',
    'issue.create',
    'issue.transition',
    'issue.close',
    'issue.reopen',
    'dashboard.read',
    'system.admin',
  ],
  EXECUTIVE_VIEWER: [
    'project.read',
    'project-member.read',
    'daily-report.read',
    'issue.read',
    'dashboard.read',
  ],
  AFTER_SALES_SUPERVISOR: [
    'project.read',
    'project.manage',
    'project-member.read',
    'project-member.manage',
    'daily-report.read',
    'daily-report.create',
    'daily-report.manage',
    'issue.read',
    'issue.create',
    'issue.transition',
    'issue.close',
    'issue.reopen',
    'dashboard.read',
  ],
  PROJECT_MANAGER: [
    'project.read',
    'project.manage',
    'project-member.read',
    'project-member.manage',
    'daily-report.read',
    'daily-report.create',
    'daily-report.manage',
    'issue.read',
    'issue.create',
    'issue.transition',
    'issue.close',
    'dashboard.read',
  ],
  ENGINEER: [
    'project.read',
    'daily-report.read',
    'daily-report.create',
    'issue.read',
    'issue.create',
    'issue.transition',
  ],
};

async function main() {
  await import('dotenv/config');
  const { hash } = await import('@node-rs/argon2');
  const { PrismaClient } = await import('@prisma/client');
  const { PrismaMariaDb } = await import('@prisma/adapter-mariadb');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required for local trial seed');
  }
  const url = new URL(databaseUrl);
  if (
    url.protocol !== 'mysql:' ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    !url.pathname ||
    url.pathname === '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('DATABASE_URL must be a MySQL connection URL');
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Local trial seed refuses a non-local MySQL host');
  }
  const port = url.port ? Number(url.port) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL has an invalid port');
  }
  const adapter = new PrismaMariaDb({
    host: url.hostname === 'localhost' ? '127.0.0.1' : url.hostname,
    port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 5,
    acquireTimeout: 5000,
    connectTimeout: 5000,
  });
  database = new PrismaClient({ adapter });
  const passwordHash = await hash(LOCAL_PASSWORD);

  for (const [code, id] of Object.entries(ids.roles)) {
    await database.role.upsert({
      where: { code },
      update: {
        name: roleName(code),
        description: 'P3 本地试用角色',
        deleted_at: null,
      },
      create: {
        id,
        code,
        name: roleName(code),
        description: 'P3 本地试用角色',
      },
    });
  }

  const permissionIds = {};
  const permissionCodes = [...new Set(Object.values(permissionsByRole).flat())];
  for (const [index, code] of permissionCodes.entries()) {
    const permission = await database.permission.upsert({
      where: { code },
      update: { name: code, deleted_at: null },
      create: {
        id: `11000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        code,
        name: code,
        description: 'P3 本地试用权限',
      },
    });
    permissionIds[code] = permission.id;
  }

  for (const [roleCode, permissionCodesForRole] of Object.entries(
    permissionsByRole,
  )) {
    for (const code of permissionCodesForRole) {
      const roleId = ids.roles[roleCode];
      const permissionId = permissionIds[code];
      await database.rolePermission.upsert({
        where: {
          role_id_permission_id: {
            role_id: roleId,
            permission_id: permissionId,
          },
        },
        update: { deleted_at: null },
        create: { role_id: roleId, permission_id: permissionId },
      });
    }
  }

  const users = [
    ['admin', 'L001', 'admin.local', '系统管理员', 'SYSTEM_ADMIN'],
    ['executive', 'L002', 'executive.local', '公司高层', 'EXECUTIVE_VIEWER'],
    [
      'supervisor',
      'L003',
      'supervisor.local',
      '售后主管',
      'AFTER_SALES_SUPERVISOR',
    ],
    ['manager', 'L004', 'manager.local', '项目经理', 'PROJECT_MANAGER'],
    ['engineer', 'L005', 'engineer.local', '现场工程师', 'ENGINEER'],
  ];
  for (const [key, employeeNo, loginName, displayName, roleCode] of users) {
    await database.user.upsert({
      where: { login_name: loginName },
      update: {
        role_id: ids.roles[roleCode],
        employee_no: employeeNo,
        display_name: displayName,
        password_hash: passwordHash,
        status: 'ACTIVE',
        deleted_at: null,
      },
      create: {
        id: ids.users[key],
        role_id: ids.roles[roleCode],
        employee_no: employeeNo,
        login_name: loginName,
        display_name: displayName,
        password_hash: passwordHash,
        status: 'ACTIVE',
      },
    });
  }

  await seedCustomer(ids.customers.alpha, 'LOCAL-C001', '本地示例客户 A');
  await seedCustomer(ids.customers.beta, 'LOCAL-C002', '本地示例客户 B');

  await database.project.upsert({
    where: { project_no: 'LOCAL-P001' },
    update: { deleted_at: null },
    create: {
      id: ids.projects.line,
      customer_id: ids.customers.alpha,
      manager_id: ids.users.manager,
      project_no: 'LOCAL-P001',
      name: '装配线交付试运行',
      status: 'RISK',
      risk_level: 'HIGH',
      planned_start_on: day('2026-09-01'),
      planned_end_on: day('2026-09-30'),
      actual_start_on: day('2026-09-02'),
      description: '仅供本地试用的虚构项目 A。',
      created_by: ids.users.admin,
      updated_by: ids.users.admin,
    },
  });
  await database.project.upsert({
    where: { project_no: 'LOCAL-P002' },
    update: { deleted_at: null },
    create: {
      id: ids.projects.vision,
      customer_id: ids.customers.beta,
      manager_id: ids.users.supervisor,
      project_no: 'LOCAL-P002',
      name: '视觉检测站调试',
      status: 'NORMAL',
      risk_level: 'LOW',
      planned_start_on: day('2026-09-05'),
      planned_end_on: day('2026-10-10'),
      actual_start_on: day('2026-09-06'),
      description: '仅供本地试用的虚构项目 B。',
      created_by: ids.users.admin,
      updated_by: ids.users.admin,
    },
  });

  await seedMember(
    '41000000-0000-4000-8000-000000000001',
    ids.projects.line,
    ids.users.manager,
    'PROJECT_MANAGER',
  );
  await seedMember(
    '41000000-0000-4000-8000-000000000002',
    ids.projects.line,
    ids.users.engineer,
    'ENGINEER',
  );
  await seedMember(
    '41000000-0000-4000-8000-000000000003',
    ids.projects.vision,
    ids.users.manager,
    'OBSERVER',
  );
  await seedMember(
    '41000000-0000-4000-8000-000000000004',
    ids.projects.vision,
    ids.users.supervisor,
    'PROJECT_MANAGER',
  );

  await seedStage(
    ids.stages.lineInstall,
    ids.projects.line,
    1,
    '设备安装',
    'DONE',
    '2026-09-08',
  );
  await seedStage(
    ids.stages.lineTrial,
    ids.projects.line,
    2,
    '联机试运行',
    'IN_PROGRESS',
    '2026-09-20',
  );
  await seedStage(
    ids.stages.visionInstall,
    ids.projects.vision,
    1,
    '视觉站调试',
    'IN_PROGRESS',
    '2026-09-25',
  );

  await database.task.upsert({
    where: { id: '60000000-0000-4000-8000-000000000001' },
    update: { deleted_at: null },
    create: {
      id: '60000000-0000-4000-8000-000000000001',
      project_id: ids.projects.line,
      owner_id: ids.users.engineer,
      title: '复核安全互锁',
      status: 'BLOCKED',
      due_on: day('2026-09-10'),
      created_by: ids.users.manager,
      updated_by: ids.users.manager,
    },
  });

  await database.dailyReport.upsert({
    where: { client_request_id: 'seed-report-local-p001-001' },
    update: { deleted_at: null },
    create: {
      id: '70000000-0000-4000-8000-000000000001',
      project_id: ids.projects.line,
      stage_id: ids.stages.lineTrial,
      author_id: ids.users.engineer,
      report_date: day('2026-09-12'),
      work_type: 'ONSITE',
      content: '完成输送线空载试运行并记录节拍。',
      progress_percent: 62,
      problem_flag: true,
      customer_feedback: '客户要求补充互锁复核记录。',
      tomorrow_plan: '复核安全互锁并进行带料测试。',
      client_request_id: 'seed-report-local-p001-001',
      created_by: ids.users.engineer,
      updated_by: ids.users.engineer,
    },
  });

  await database.issue.upsert({
    where: { client_request_id: 'seed-issue-local-p001-001' },
    update: { deleted_at: null },
    create: {
      id: '80000000-0000-4000-8000-000000000001',
      project_id: ids.projects.line,
      creator_id: ids.users.engineer,
      owner_id: ids.users.engineer,
      issue_no: 'LOCAL-ISS-001',
      title: '安全门互锁信号偶发延迟',
      description: '本地试用虚构问题，不代表真实设备。',
      status: 'VERIFYING',
      category: 'ELECTRICAL',
      risk_level: 'HIGH',
      due_on: day('2026-09-15'),
      root_cause: '接插件压接一致性待验证。',
      solution: '重新压接并增加连续触发测试。',
      client_request_id: 'seed-issue-local-p001-001',
      created_by: ids.users.engineer,
      updated_by: ids.users.engineer,
    },
  });
  await database.issueLog.upsert({
    where: { id: '81000000-0000-4000-8000-000000000001' },
    update: {},
    create: {
      id: '81000000-0000-4000-8000-000000000001',
      issue_id: '80000000-0000-4000-8000-000000000001',
      actor_id: ids.users.engineer,
      action: 'TRANSITION',
      from_status: 'RESOLVING',
      to_status: 'VERIFYING',
      comment: '完成整改，等待项目经理验证关闭。',
    },
  });

  console.log(
    'P3 local trial seed complete. Login: manager.local / ChangeMeLocalOnly!2026',
  );
}

async function seedCustomer(id, customerCode, name) {
  await database.customer.upsert({
    where: { customer_code: customerCode },
    update: { name, deleted_at: null },
    create: {
      id,
      customer_code: customerCode,
      name,
      notes: '虚构的本地试用数据',
    },
  });
}

async function seedMember(id, projectId, userId, memberRole) {
  await database.projectMember.upsert({
    where: { project_id_user_id: { project_id: projectId, user_id: userId } },
    update: { member_role: memberRole, left_on: null, deleted_at: null },
    create: {
      id,
      project_id: projectId,
      user_id: userId,
      member_role: memberRole,
      joined_on: day('2026-09-01'),
    },
  });
}

async function seedStage(id, projectId, sequence, name, status, plannedEndOn) {
  await database.projectStage.upsert({
    where: { project_id_sequence: { project_id: projectId, sequence } },
    update: {
      name,
      status,
      planned_end_on: day(plannedEndOn),
      deleted_at: null,
    },
    create: {
      id,
      project_id: projectId,
      sequence,
      name,
      status,
      planned_end_on: day(plannedEndOn),
    },
  });
}

function roleName(code) {
  return {
    SYSTEM_ADMIN: '系统管理员',
    EXECUTIVE_VIEWER: '公司高层',
    AFTER_SALES_SUPERVISOR: '售后主管',
    PROJECT_MANAGER: '项目经理',
    ENGINEER: '工程师',
  }[code];
}

function day(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database?.$disconnect();
  });
