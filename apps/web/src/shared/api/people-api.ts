import type {
  CreatePersonnelRequest,
  PersonnelListResponse,
  PersonnelOptionsResponse,
  PersonnelResponse,
  UpdatePersonnelRequest,
} from '@wztk/contracts';

import { api } from './client';

export async function fetchPersonnel(signal?: AbortSignal) {
  return (await api.get<PersonnelListResponse>('/personnel', { signal })).data
    .data;
}

export async function fetchPersonnelOptions(signal?: AbortSignal) {
  return (
    await api.get<PersonnelOptionsResponse>('/personnel/options', { signal })
  ).data.data;
}

export async function createPersonnel(body: CreatePersonnelRequest) {
  return (await api.post<PersonnelResponse>('/personnel', body)).data.data;
}

export async function updatePersonnel(
  id: string,
  body: UpdatePersonnelRequest,
) {
  return (await api.patch<PersonnelResponse>(`/personnel/${id}`, body)).data
    .data;
}
