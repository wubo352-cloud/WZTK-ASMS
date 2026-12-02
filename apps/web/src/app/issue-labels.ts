import type { IssueCategory } from '@wztk/contracts';

export const issueCategories: Record<IssueCategory, string> = {
  MECHANICAL: '机械',
  ELECTRICAL: '电气',
  SOFTWARE: '软件',
  PROCESS: '工艺',
  QUALITY: '质量',
  OTHER: '其他',
};
