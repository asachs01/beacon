import { useState } from 'react';
import {
  LayoutDashboard,
  Calendar,
  ListChecks,
  ShoppingCart,
  ClipboardList,
  Trophy,
  Music,
  Image,
  Settings,
  Timer as TimerIcon,
  CloudSun,
  UtensilsCrossed,
  MoreHorizontal,
  X,
} from 'lucide-react';
import beaconIcon from '../assets/beacon-app-icon.svg';
import { useTranslation, type TranslationKey } from '../i18n';
import { isTabHidden, splitMobileTabs, type HideableTab } from '../display/hidden-tabs';

export type SidebarView = HideableTab | 'settings';

interface SidebarProps {
  activeView: SidebarView;
  onChangeView: (view: SidebarView) => void;
  position?: 'left' | 'right' | 'bottom';
  /** Guest mode hides Settings. Family and reward edits live there. */
  showSettings?: boolean;
  /** Tabs switched off under Settings → Appearance. Settings itself always shows. */
  hiddenTabs?: readonly string[];
}

const ICON_SIZE = 24;
const STROKE_WIDTH = 1.5;

export interface NavItem {
  id: HideableTab;
  icon: React.ReactNode;
  labelKey: TranslationKey;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', icon: <LayoutDashboard size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.dashboard' },
  { id: 'calendar', icon: <Calendar size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.calendar' },
  { id: 'chores', icon: <ListChecks size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.chores' },
  { id: 'grocery', icon: <ShoppingCart size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.grocery' },
  { id: 'meals', icon: <UtensilsCrossed size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.meals' },
  { id: 'tasks', icon: <ClipboardList size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.tasks' },
  { id: 'leaderboard', icon: <Trophy size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.leaderboard' },
  { id: 'music', icon: <Music size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.music' },
  { id: 'photos', icon: <Image size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.photos' },
  { id: 'timer', icon: <TimerIcon size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.timer' },
  { id: 'weather', icon: <CloudSun size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />, labelKey: 'nav.weather' },
];

export function Sidebar({
  activeView,
  onChangeView,
  position = 'left',
  showSettings = true,
  hiddenTabs = [],
}: SidebarProps) {
  const { t } = useTranslation();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const navItems = NAV_ITEMS.filter((item) => !isTabHidden(hiddenTabs, item.id));
  const mobileSplit = splitMobileTabs(navItems.map((item) => item.id));
  const mobileTabItems = navItems.filter((item) => mobileSplit.bar.includes(item.id));
  const mobileOverflowItems = navItems.filter((item) => mobileSplit.more.includes(item.id));
  const showMore = mobileOverflowItems.length > 0 || showSettings;

  const handleMobileNav = (view: SidebarView) => {
    onChangeView(view);
    setMobileMoreOpen(false);
  };

  return (
    <>
      {/* Desktop sidebar */}
      <nav
        className={`sidebar sidebar--desktop sidebar--${position}`}
        aria-label={t('nav.mainNavigation')}
        style={position === 'bottom' ? { display: 'none' } : undefined}
      >
        {/* Beacon logo */}
        <div className="sidebar-logo">
          <img src={beaconIcon} alt="Beacon" width={32} height={32} />
        </div>

        {/* Main nav icons */}
        <div className="sidebar-nav-group">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`sidebar-icon ${activeView === item.id ? 'sidebar-icon--active' : ''}`}
              onClick={() => onChangeView(item.id)}
              title={t(item.labelKey)}
              aria-label={t(item.labelKey)}
            >
              {item.icon}
              <span className="sidebar-icon-label">{t(item.labelKey)}</span>
            </button>
          ))}
        </div>

        {/* Divider */}
        <div className="sidebar-divider" />

        {/* Bottom utility icons */}
        {showSettings && (
        <div className="sidebar-nav-group sidebar-nav-group--bottom">
          <button
            type="button"
            className={`sidebar-icon ${activeView === 'settings' ? 'sidebar-icon--active' : ''}`}
            onClick={() => onChangeView('settings')}
            title={t('nav.settings')}
            aria-label={t('nav.settings')}
          >
            <Settings size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />
            <span className="sidebar-icon-label">{t('nav.settings')}</span>
          </button>
        </div>
        )}
      </nav>

      {/* Slot above the bottom nav. The Call button docks here when this bar is the layout in use. */}
      <div className="intercom-dock" data-intercom-dock="" />

      {/* Mobile bottom tab bar (hidden on desktop via CSS) */}
      <nav className="mobile-tab-bar" aria-label={t('nav.mainNavigation')}>
        {mobileTabItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-tab ${activeView === item.id ? 'mobile-tab--active' : ''}`}
            onClick={() => handleMobileNav(item.id)}
            aria-label={t(item.labelKey)}
          >
            {item.icon}
            <span className="mobile-tab-label">{t(item.labelKey)}</span>
          </button>
        ))}
        {/* More button */}
        {showMore && (
        <button
          type="button"
          className={`mobile-tab ${mobileMoreOpen ? 'mobile-tab--active' : ''}`}
          onClick={() => setMobileMoreOpen((prev) => !prev)}
          aria-label={t('nav.more')}
        >
          <MoreHorizontal size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />
          <span className="mobile-tab-label">{t('nav.more')}</span>
        </button>
        )}

        {/* Overflow menu */}
        {mobileMoreOpen && (
          <>
            <div
              className="mobile-more-backdrop"
              onClick={() => setMobileMoreOpen(false)}
            />
            <div className="mobile-more-menu">
              <div className="mobile-more-header">
                <span className="mobile-more-title">{t('nav.more')}</span>
                <button
                  type="button"
                  className="mobile-more-close"
                  onClick={() => setMobileMoreOpen(false)}
                  aria-label={t('nav.closeMenu')}
                >
                  <X size={20} strokeWidth={2} />
                </button>
              </div>
              {mobileOverflowItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`mobile-more-item ${activeView === item.id ? 'mobile-more-item--active' : ''}`}
                  onClick={() => handleMobileNav(item.id)}
                >
                  {item.icon}
                  <span>{t(item.labelKey)}</span>
                </button>
              ))}
              {showSettings && (
              <button
                type="button"
                className={`mobile-more-item ${activeView === 'settings' ? 'mobile-more-item--active' : ''}`}
                onClick={() => handleMobileNav('settings')}
              >
                <Settings size={ICON_SIZE} strokeWidth={STROKE_WIDTH} />
                <span>{t('nav.settings')}</span>
              </button>
              )}
            </div>
          </>
        )}
      </nav>
    </>
  );
}
