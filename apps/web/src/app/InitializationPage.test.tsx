import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InitializationPage } from './InitializationPage';

vi.mock('axios');

const mockedAxios = vi.mocked(axios, true);

describe('InitializationPage', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the product, Phase 0 boundary, and a successful health state', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        status: 'ok',
        service: 'wztk-asms-api',
        phase: 'P0',
      },
    });

    render(<InitializationPage />);

    expect(screen.getByText('WZTK-ASMS')).toBeInTheDocument();
    expect(screen.getByText('正在检查连接')).toBeInTheDocument();
    expect(await screen.findByText('API 连接正常')).toBeInTheDocument();
    expect(
      screen.getByText(/不包含登录、项目、日报、问题/),
    ).toBeInTheDocument();
  });

  it('offers a keyboard-accessible retry after a failed health check', async () => {
    const user = userEvent.setup();
    mockedAxios.get
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        data: {
          status: 'ok',
          service: 'wztk-asms-api',
          phase: 'P0',
        },
      });

    render(<InitializationPage />);

    expect(await screen.findByText('API 暂时不可用')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新检查' }));
    expect(await screen.findByText('API 连接正常')).toBeInTheDocument();
  });
});
