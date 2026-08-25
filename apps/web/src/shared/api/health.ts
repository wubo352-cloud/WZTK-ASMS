import type { HealthResponse } from '@wztk/contracts';
import axios from 'axios';

export async function fetchApiHealth(): Promise<HealthResponse> {
  const response = await axios.get<HealthResponse>('/api/v1/health', {
    timeout: 5000,
  });

  return response.data;
}
