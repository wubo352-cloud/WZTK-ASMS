import type {
  PersonnelDepartmentCode,
  PersonnelPositionCode,
} from '@wztk/contracts';

export const positionLabels: Record<PersonnelPositionCode, string> = {
  GENERAL_MANAGER: '总经理',
  PROJECT_DIRECTOR: '项目总监',
  R_AND_D_DIRECTOR: '研发总监',
  AFTER_SALES_DIRECTOR: '售后总监',
  PLC_SUPERVISOR: 'PLC 主管',
  PC_SUPERVISOR: 'PC 主管',
  AFTER_SALES_SUPERVISOR: '售后主管',
  PC_ENGINEER: 'PC 工程师',
  PLC_ENGINEER: 'PLC 工程师',
  AFTER_SALES_ENGINEER: '售后工程师',
};

export const departmentLabels: Record<PersonnelDepartmentCode, string> = {
  EXECUTIVE: '总经办',
  PROJECT: '项目部',
  R_AND_D: '研发部',
  PC: 'PC',
  PLC: 'PLC',
  AFTER_SALES: '售后部',
};
