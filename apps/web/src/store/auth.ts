import { useImStore } from './im';
import { create } from 'zustand';
import { api } from '@/lib/api';

export interface MembershipOrg {
  id: string;
  name: string;
  slug: string;
  status: string;
  membershipId: string;
  membershipStatus: string;
  deptId: string | null;
  roleKeys: string[];
  roleNames: string[];
}

interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  isPlatformAdmin?: boolean;
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  organizations: MembershipOrg[];
  currentOrgId: string | null;
  perms: string[];
  roleKeys: string[];
  setToken: (t: string) => void;
  setCurrentOrg: (id: string) => Promise<void>;
  logout: () => void;
  loadProfile: () => Promise<void>;
  loadOrgContext: () => Promise<void>;
  hasPerm: (p: string) => boolean;
}

function matchPerm(granted: string[], required: string): boolean {
  if (granted.includes('*')) return true;
  if (granted.includes(required)) return true;
  // 模块级通配：如 project:* 命中 project:edit
  const [module] = required.split(':');
  return granted.includes(`${module}:*`);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: typeof window !== 'undefined' ? localStorage.getItem('access_token') : null,
  user: null,
  organizations: [],
  currentOrgId:
    typeof window !== 'undefined' ? localStorage.getItem('current_org_id') : null,
  perms: [],
  roleKeys: [],

  setToken: (t) => {
    localStorage.setItem('access_token', t);
    set({ token: t });
  },

  setCurrentOrg: async (id) => {
    const previous = get().currentOrgId;
    if (!get().organizations.some(o=>o.id===id && o.membershipStatus==='ACTIVE')) throw new Error('组织成员资格无效');
    useImStore.setState({conversations:[],messages:[],currentConversationId:null});
    localStorage.setItem('current_org_id', id);
    set({ currentOrgId: id, perms: [], roleKeys: [] });
    try { await get().loadOrgContext(); } catch(e) { if(previous) {localStorage.setItem('current_org_id',previous);set({currentOrgId:previous});await get().loadOrgContext();} throw e; }
  },

  logout: () => {
    useImStore.setState({conversations:[],messages:[],currentConversationId:null});
    localStorage.removeItem('access_token');
    localStorage.removeItem('current_org_id');
    set({
      token: null,
      user: null,
      organizations: [],
      currentOrgId: null,
      perms: [],
      roleKeys: [],
    });
  },

  loadProfile: async () => {
    const { data } = await api.get('/users/me');
    const organizations: MembershipOrg[] = (data.organizations ?? []).filter((o:MembershipOrg)=>o.membershipStatus==='ACTIVE' && o.status==='ACTIVE');
    set({
      user: {
        id: data.id,
        email: data.email,
        name: data.name,
        avatarUrl: data.avatarUrl,
        isPlatformAdmin:data.isPlatformAdmin,
      },
      organizations,
    });

    if (!organizations.some(o=>o.id===get().currentOrgId) && organizations.length > 0) {
      await get().setCurrentOrg(organizations[0].id);
    } else if (organizations.length) {
      await get().loadOrgContext();
    } else { localStorage.removeItem('current_org_id'); set({currentOrgId:null,perms:[],roleKeys:[]}); }
  },

  loadOrgContext: async () => {
    const orgId = get().currentOrgId;
    if (!orgId) return;
    const { data } = await api.get('/organizations/current');
    if (get().currentOrgId === orgId) set({ perms: data.perms ?? [], roleKeys: data.roleKeys ?? [] });
  },

  hasPerm: (p) => {
    const { perms, roleKeys, user } = get();
    if(/^(menu:|dict:|config:|logininfor:|platform:|monitor:(online|server|cache|job|db):)/.test(p))return !!user?.isPlatformAdmin;
    if (roleKeys.includes('OWNER')) return true;
    return matchPerm(perms, p);
  },
}));
