import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Info } from 'lucide-react';
import { ModuleId } from '../types/erp';
import { useLanguage } from '../i18n/LanguageContext';

export interface DesktopTopMenuItem {
  id: ModuleId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  highlight?: boolean;
  alwaysOn?: boolean;
  adminOnly?: boolean;
}

interface DesktopTopMenuBarProps {
  items: DesktopTopMenuItem[];
  activeModule: ModuleId;
  onNavigate: (moduleId: ModuleId) => void;
  disabled?: boolean;
}

interface MenuGroupDef {
  id: string;
  label: string;
  moduleIds: ModuleId[];
}

const MENU_GROUP_DEFS: MenuGroupDef[] = [
  {
    id: 'file',
    label: 'File',
    moduleIds: ['dashboard', 'branch_management', 'backup_restore'],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    moduleIds: ['inventory', 'stock_checking', 'barcode_mgmt'],
  },
  {
    id: 'purchases',
    label: 'Purchases',
    moduleIds: ['purchase_management', 'purchase_returns', 'suppliers'],
  },
  {
    id: 'sales',
    label: 'Sales',
    moduleIds: [
      'sales_billing',
      'mobile_accessories',
      'watch_module',
      'mobile_repairing',
      'mobile_service',
      'sales_returns',
      'warranty_collection',
      'warranty_diary',
      'customers',
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts',
    moduleIds: [
      'cashbook',
      'daily_cash',
      'customer_dues',
      'supplier_payments',
      'party_statement',
      'recharge_management',
      'shop_money_access',
      'expenses',
      'salary_advance',
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    moduleIds: ['reports', 'stock_history', 'audit_logs'],
  },
  {
    id: 'system',
    label: 'System',
    moduleIds: ['employees', 'role_management', 'settings'],
  },
];

const DIRECT_TOP_BAR_IDS = new Set<ModuleId>(['software_updates', 'about_me']);

export const DesktopTopMenuBar: React.FC<DesktopTopMenuBarProps> = ({
  items,
  activeModule,
  onNavigate,
  disabled = false,
}) => {
  const { t, isRtl } = useLanguage();
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const barRef = useRef<HTMLElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const { groups, softwareUpdatesItem, aboutItem } = useMemo(() => {
    const byId = new Map<ModuleId, DesktopTopMenuItem>();
    for (const item of items) {
      byId.set(item.id, item);
    }

    const assigned = new Set<ModuleId>();
    const builtGroups: Array<{ id: string; label: string; items: DesktopTopMenuItem[] }> = [];

    for (const def of MENU_GROUP_DEFS) {
      const groupItems: DesktopTopMenuItem[] = [];
      for (const mId of def.moduleIds) {
        const found = byId.get(mId);
        if (found) {
          groupItems.push(found);
          assigned.add(mId);
        }
      }
      if (groupItems.length > 0) {
        builtGroups.push({ id: def.id, label: def.label, items: groupItems });
      }
    }

    const extraItems = items.filter(
      (it) => !assigned.has(it.id) && !DIRECT_TOP_BAR_IDS.has(it.id)
    );
    if (extraItems.length > 0) {
      builtGroups.push({ id: 'options', label: 'Options', items: extraItems });
    }

    return {
      groups: builtGroups,
      softwareUpdatesItem: byId.get('software_updates') || null,
      aboutItem: byId.get('about_me') || null,
    };
  }, [items]);

  useEffect(() => {
    if (!openGroupId) return;
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenGroupId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        const prev = openGroupId;
        setOpenGroupId(null);
        triggerRefs.current[prev]?.focus();
      }
    };
    window.addEventListener('mousedown', handleOutside, true);
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside, true);
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [openGroupId]);

  const switchGroupByOffset = (currentId: string, delta: number) => {
    if (groups.length === 0) return;
    const idx = groups.findIndex((g) => g.id === currentId);
    if (idx === -1) return;
    const step = isRtl ? -delta : delta;
    const nextIdx = (idx + step + groups.length) % groups.length;
    const nextGroup = groups[nextIdx];
    setOpenGroupId(nextGroup.id);
    window.setTimeout(() => {
      triggerRefs.current[nextGroup.id]?.focus();
    }, 0);
  };

  const handleGroupKeyDown = (e: React.KeyboardEvent, groupId: string) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      switchGroupByOffset(groupId, 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      switchGroupByOffset(groupId, -1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpenGroupId(groupId);
      window.setTimeout(() => {
        const firstBtn = dropdownRef.current?.querySelector<HTMLButtonElement>('button[data-topmenu-item]');
        firstBtn?.focus();
      }, 0);
    }
  };

  const handleDropdownKeyDown = (e: React.KeyboardEvent, groupId: string) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      switchGroupByOffset(groupId, 1);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      switchGroupByOffset(groupId, -1);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = Array.from(
      dropdownRef.current?.querySelectorAll<HTMLButtonElement>('button[data-topmenu-item]') || []
    );
    if (buttons.length === 0) return;
    e.preventDefault();
    const cur = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'ArrowDown'
        ? cur < 0
          ? 0
          : (cur + 1) % buttons.length
        : cur <= 0
        ? buttons.length - 1
        : cur - 1;
    buttons[next]?.focus();
  };

  const handleSelectItem = (moduleId: ModuleId) => {
    setOpenGroupId(null);
    onNavigate(moduleId);
  };

  return (
    <nav
      ref={barRef}
      data-erp-desktop-top-menubar="true"
      aria-label={t('Desktop Menu Bar')}
      className="no-print hidden lg:flex shrink-0 relative z-50 h-7 w-full items-center gap-0.5 px-2 border-b border-[#C6DBF5]/80 dark:border-slate-700/80 bg-gradient-to-r from-[#EEF4FC] via-[#FCECF0] to-[#FBF6F1] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-[11px] font-semibold text-[#1A2638] dark:text-slate-200 select-none"
    >
      <span className="inline-flex items-center gap-0.5 pr-1.5 mr-0.5 text-[10px] font-black tracking-wider text-[#1D4ED8] dark:text-cyan-300 border-r border-[#C6DBF5] dark:border-slate-700 uppercase shrink-0">
        <span>{t('MENU')}</span>
        <ChevronRight className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} />
      </span>

      <div className="flex items-center gap-0.5 min-w-0 flex-1 overflow-visible">
        {groups.map((group) => {
          const isOpen = openGroupId === group.id;
          const hasActiveChild = group.items.some((it) => it.id === activeModule);
          return (
            <div key={group.id} className="relative shrink-0">
              <button
                ref={(el) => {
                  triggerRefs.current[group.id] = el;
                }}
                type="button"
                disabled={disabled}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => setOpenGroupId((prev) => (prev === group.id ? null : group.id))}
                onMouseEnter={() => {
                  if (openGroupId !== null && openGroupId !== group.id) {
                    setOpenGroupId(group.id);
                  }
                }}
                onKeyDown={(e) => handleGroupKeyDown(e, group.id)}
                className={`h-[22px] px-2 rounded-[4px] inline-flex items-center gap-1 whitespace-nowrap transition focus:outline-none focus-visible:ring-1 focus-visible:ring-[#1D4ED8] disabled:opacity-50 ${
                  isOpen
                    ? 'bg-[#1D4ED8] text-white shadow-sm'
                    : hasActiveChild
                    ? 'bg-[#C6DBF5]/65 dark:bg-cyan-950/70 text-[#1D4ED8] dark:text-cyan-200 font-bold'
                    : 'hover:bg-[#C6DBF5]/45 dark:hover:bg-slate-800 text-[#1A2638] dark:text-slate-200'
                }`}
              >
                <span>{t(group.label)}</span>
                <ChevronDown className="w-2.5 h-2.5 opacity-70" />
              </button>

              {isOpen && (
                <div
                  ref={dropdownRef}
                  role="menu"
                  onKeyDown={(e) => handleDropdownKeyDown(e, group.id)}
                  className={`absolute ${
                    isRtl ? 'right-0' : 'left-0'
                  } top-full mt-0.5 min-w-[235px] max-w-[300px] max-h-[75vh] overflow-y-auto rounded-lg border border-[#C6DBF5] dark:border-slate-700 bg-white/98 dark:bg-slate-900/98 shadow-xl py-1 z-50 backdrop-blur-md`}
                >
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeModule === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        data-topmenu-item={item.id}
                        onClick={() => handleSelectItem(item.id)}
                        className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-start transition focus:outline-none ${
                          isActive
                            ? 'bg-[#1D4ED8] text-white font-bold'
                            : item.highlight
                            ? 'text-[#1D4ED8] dark:text-cyan-300 font-bold hover:bg-[#EEF4FC] dark:hover:bg-slate-800 focus:bg-[#EEF4FC] dark:focus:bg-slate-800'
                            : 'text-[#1A2638] dark:text-slate-200 hover:bg-[#EEF4FC] dark:hover:bg-slate-800 focus:bg-[#EEF4FC] dark:focus:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive
                                ? 'text-white'
                                : item.highlight
                                ? 'text-[#1D4ED8] dark:text-cyan-300'
                                : 'text-[#56657A] dark:text-slate-400'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.alwaysOn && (
                          <span
                            className={`shrink-0 text-[9px] px-1 py-0.5 rounded font-mono font-bold ltr-keep ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            ON
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {softwareUpdatesItem && (
          <button
            type="button"
            disabled={disabled}
            data-topmenu-direct="software_updates"
            onClick={() => handleSelectItem('software_updates')}
            className={`h-[22px] px-2 rounded-[4px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-[#1D4ED8] disabled:opacity-50 ${
              activeModule === 'software_updates'
                ? 'bg-[#1D4ED8] text-white font-bold shadow-sm'
                : 'hover:bg-[#C6DBF5]/45 dark:hover:bg-slate-800 text-[#1A2638] dark:text-slate-200'
            }`}
          >
            <RefreshCw className="w-3 h-3 opacity-80" />
            <span>{t('Software Updates')}</span>
          </button>
        )}

        {aboutItem && (
          <button
            type="button"
            disabled={disabled}
            data-topmenu-direct="about_me"
            onClick={() => handleSelectItem('about_me')}
            className={`h-[22px] px-2 rounded-[4px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-[#1D4ED8] disabled:opacity-50 ${
              activeModule === 'about_me'
                ? 'bg-[#1D4ED8] text-white font-bold shadow-sm'
                : 'hover:bg-[#C6DBF5]/45 dark:hover:bg-slate-800 text-[#1A2638] dark:text-slate-200'
            }`}
          >
            <Info className="w-3 h-3 opacity-80" />
            <span>{t('About')}</span>
          </button>
        )}
      </div>
    </nav>
  );
};
