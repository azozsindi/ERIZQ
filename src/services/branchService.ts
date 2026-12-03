import { Branch, BranchStatus, UserProfile } from '../types/erizq';
import { apiGetJson, apiPatchJson, apiPostJson } from './apiClient';

export async function fetchBranchesForUser(_profile: UserProfile): Promise<Branch[]> {
  const data = await apiGetJson<{ branches: Branch[] }>('/api/branches');
  return data.branches;
}

export interface SaveBranchInput {
  branchName: string;
  branchCode: string;
  location: string;
  managerId?: string;
  managerName?: string;
  operatingDays: number[];
}

export async function createBranch(input: SaveBranchInput, _actor: UserProfile): Promise<Branch> {
  const data = await apiPostJson<{ branch: Branch }>('/api/branches', input);
  return data.branch;
}

export async function updateBranch(
  branch: Branch,
  updates: SaveBranchInput & { status: BranchStatus },
  _actor: UserProfile,
): Promise<void> {
  await apiPatchJson<{ branch: Branch }>(`/api/branches/${encodeURIComponent(branch.branchId)}`, updates);
}

export async function toggleBranchStatus(branch: Branch, actor: UserProfile): Promise<void> {
  const nextStatus: BranchStatus = branch.status === 'active' ? 'inactive' : 'active';
  await updateBranch(
    branch,
    {
      branchName: branch.branchName,
      branchCode: branch.branchCode,
      location: branch.location,
      managerId: branch.managerId,
      managerName: branch.managerName,
      operatingDays: branch.operatingDays,
      status: nextStatus,
    },
    actor,
  );
}
