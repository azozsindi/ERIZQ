import { AccountStatus, UserProfile, UserRole } from '../types/erizq';
import { apiGetJson, apiPatchJson, apiPostJson } from './apiClient';

export async function fetchAllEmployees(): Promise<UserProfile[]> {
  const data = await apiGetJson<{ employees: UserProfile[] }>('/api/employees');
  return data.employees;
}

export interface CreateEmployeeInput {
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
  branchId: string;
  branchName: string;
}

export interface CreateEmployeeResult {
  employee: UserProfile;
  message: string;
}

export async function createEmployeeAccount(
  input: CreateEmployeeInput,
  _actor: UserProfile,
): Promise<CreateEmployeeResult> {
  return apiPostJson<CreateEmployeeResult>('/api/employees', {
    fullName: input.fullName,
    username: input.username,
    password: input.password,
    role: input.role,
    branchId: input.branchId,
  });
}

export interface UpdateEmployeeInput {
  fullName: string;
  username: string;
  role: UserRole;
  branchId: string;
  branchName: string;
  accountStatus: AccountStatus;
}

export async function updateEmployeeProfile(
  target: UserProfile,
  updates: UpdateEmployeeInput,
  _actor: UserProfile,
): Promise<void> {
  await apiPatchJson<{ employee: UserProfile }>(
    `/api/employees/${encodeURIComponent(target.uid)}`,
    {
      fullName: updates.fullName,
      username: updates.username,
      role: updates.role,
      branchId: updates.branchId,
      accountStatus: updates.accountStatus,
    },
  );
}

export async function resetEmployeePassword(uid: string, newPassword: string): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/employees/${encodeURIComponent(uid)}/reset-password`,
    { newPassword },
  );
}
