import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { fetchPersonalSpaceData, fetchUsers } from '../services/supabaseService';
import { processTaskData } from '../utils/dataProcessor';
import {
  format,
  addDays,
  subDays,
  isSameDay,
  startOfDay,
  endOfDay
} from 'date-fns';
import {
  Filter,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowUpDown,
  RefreshCw,
  Calendar,
  Clock,
  Users,
  Layers,
  EyeOff
} from 'lucide-react';
import NeumorphicSearch from './buttons/NeumorphicSearch';
import NeumorphicDropdown from './buttons/NeumorphicDropdown';
import NeumorphicMultiDropdown from './buttons/NeumorphicMultiDropdown';
import PillSwitcher from './buttons/PillSwitcher';
import { GanttIcon, PerformanceIcon } from './buttons/CustomIcons';

// Timeline configuration: 08:30 to 18:00 (9.5 hours = 570 minutes)
const DAY_START_MIN = 8 * 60 + 30;  // 08:30 -> 510
const DAY_END_MIN = 18 * 60;        // 18:00 -> 1080
const TOTAL_DAY_MIN = DAY_END_MIN - DAY_START_MIN; // 570

const MORNING_BUFFER_END = 9 * 60;  // 09:00 -> 540
const LUNCH_START_MIN = 12 * 60 + 30; // 12:30 -> 750
const LUNCH_END_MIN = 13 * 60 + 30;   // 13:30 -> 810

const TIMELINE_TICKS = [
  { min: 8 * 60 + 30, label: '08:30', isMajor: true },
  { min: 9 * 60, label: '09:00', isMajor: true },
  { min: 10 * 60, label: '10:00', isMajor: false },
  { min: 11 * 60, label: '11:00', isMajor: false },
  { min: 12 * 60, label: '12:00', isMajor: false },
  { min: 12 * 60 + 30, label: '12:30', isMajor: true },
  { min: 13 * 60 + 30, label: '13:30', isMajor: true },
  { min: 14 * 60 + 30, label: '14:30', isMajor: false },
  { min: 15 * 60 + 30, label: '15:30', isMajor: false },
  { min: 16 * 60 + 30, label: '16:30', isMajor: false },
  { min: 17 * 60 + 30, label: '17:30', isMajor: false },
  { min: 18 * 60, label: '18:00', isMajor: true }
];

const BAR_PALETTE = [
  { lightBg: 'bg-pink-500/15 dark:bg-pink-500/20', darkBg: 'bg-pink-500/50 dark:bg-pink-500/60', border: 'border-pink-500', text: 'text-pink-950 dark:text-pink-50', marker: '#ec4899' },
  { lightBg: 'bg-sky-500/15 dark:bg-sky-500/20', darkBg: 'bg-sky-500/50 dark:bg-sky-500/60', border: 'border-sky-600 dark:border-sky-400', text: 'text-sky-950 dark:text-sky-50', marker: '#0284c7' },
  { lightBg: 'bg-amber-500/15 dark:bg-amber-500/20', darkBg: 'bg-amber-600/50 dark:bg-amber-500/60', border: 'border-amber-700 dark:border-amber-400', text: 'text-amber-950 dark:text-amber-50', marker: '#b45309' },
  { lightBg: 'bg-emerald-500/15 dark:bg-emerald-500/20', darkBg: 'bg-emerald-500/50 dark:bg-emerald-500/60', border: 'border-emerald-600 dark:border-emerald-400', text: 'text-emerald-950 dark:text-emerald-50', marker: '#059669' },
  { lightBg: 'bg-indigo-500/15 dark:bg-indigo-500/20', darkBg: 'bg-indigo-500/50 dark:bg-indigo-500/60', border: 'border-indigo-500', text: 'text-indigo-950 dark:text-indigo-50', marker: '#6366f1' },
  { lightBg: 'bg-violet-500/15 dark:bg-violet-500/20', darkBg: 'bg-violet-500/50 dark:bg-violet-500/60', border: 'border-violet-500', text: 'text-violet-950 dark:text-violet-50', marker: '#8b5cf6' },
  { lightBg: 'bg-rose-500/15 dark:bg-rose-500/20', darkBg: 'bg-rose-500/50 dark:bg-rose-500/60', border: 'border-rose-500', text: 'text-rose-950 dark:text-rose-50', marker: '#f43f5e' },
  { lightBg: 'bg-teal-500/15 dark:bg-teal-500/20', darkBg: 'bg-teal-500/50 dark:bg-teal-500/60', border: 'border-teal-500', text: 'text-teal-950 dark:text-teal-50', marker: '#14b8a6' }
];

const COMPLETED_BAR_STYLE = {
  lightBg: 'bg-slate-300/45 dark:bg-slate-700/40',
  darkBg: 'bg-slate-500/65 dark:bg-slate-500/70',
  border: 'border-slate-500 dark:border-slate-400',
  text: 'text-slate-900 dark:text-slate-100',
  marker: '#64748b'
};

const OVERRUN_HATCH_STYLE = {
  backgroundImage:
    'repeating-linear-gradient(45deg, rgba(239, 68, 68, 0.4) 0px, rgba(239, 68, 68, 0.4) 2px, transparent 2px, transparent 8px), repeating-linear-gradient(-45deg, rgba(239, 68, 68, 0.4) 0px, rgba(239, 68, 68, 0.4) 2px, transparent 2px, transparent 8px)',
  backgroundColor: 'rgba(254, 226, 226, 0.35)',
  borderColor: '#ef4444'
};

const advanceWorkingMinutes = (startMin, durationMin) => {
  if (durationMin <= 0) return startMin;
  let cur = startMin;
  let rem = durationMin;

  if (cur < LUNCH_START_MIN) {
    const beforeLunch = Math.min(rem, LUNCH_START_MIN - cur);
    cur += beforeLunch;
    rem -= beforeLunch;
  }
  if (rem > 0 && cur >= LUNCH_START_MIN && cur < LUNCH_END_MIN) {
    cur = LUNCH_END_MIN;
  }
  if (rem > 0) {
    cur += rem;
  }
  return Math.min(DAY_END_MIN, cur);
};

const calcWorkingMinutesOnDate = (rangeStart, rangeEnd, targetDate) => {
  const dayStart = startOfDay(targetDate);
  const dayEnd = endOfDay(targetDate);
  if (rangeEnd < dayStart || rangeStart > dayEnd) return 0;

  const sMin = isSameDay(rangeStart, targetDate)
    ? Math.max(DAY_START_MIN, rangeStart.getHours() * 60 + rangeStart.getMinutes())
    : DAY_START_MIN;
  const eMin = isSameDay(rangeEnd, targetDate)
    ? Math.min(DAY_END_MIN, rangeEnd.getHours() * 60 + rangeEnd.getMinutes())
    : DAY_END_MIN;

  if (eMin <= sMin) return 0;
  const lunchOverlap = Math.max(0, Math.min(eMin, LUNCH_END_MIN) - Math.max(sMin, LUNCH_START_MIN));
  return Math.max(0, eMin - sMin - lunchOverlap);
};

const calcDayShareHours = (rangeStart, rangeEnd, totalHours, targetDate) => {
  if (!totalHours || totalHours <= 0) return 0;
  if (isSameDay(rangeStart, rangeEnd)) {
    return isSameDay(rangeStart, targetDate) ? Number(totalHours.toFixed(2)) : 0;
  }
  const dayMin = calcWorkingMinutesOnDate(rangeStart, rangeEnd, targetDate);
  if (dayMin <= 0) return 0;

  let totalMin = 0;
  let cur = startOfDay(rangeStart);
  const lastDay = startOfDay(rangeEnd);
  let guard = 0;
  while (cur <= lastDay && guard < 90) {
    totalMin += calcWorkingMinutesOnDate(rangeStart, rangeEnd, cur);
    cur = addDays(cur, 1);
    guard++;
  }
  if (totalMin <= 0) return Number((dayMin / 60).toFixed(2));
  return Number(((totalHours * dayMin) / totalMin).toFixed(2));
};

const isTaskCompleted = (task) => {
  if (!task) return false;
  if (task.date_complete || task.date_checked) return true;
  const st = (task.status ?? '').toString().toLowerCase();
  return st.includes('complete') || st.includes('done') || st.includes('finish') || st === '3' || st === '4';
};

const toMinutesOfDay = (d) => d.getHours() * 60 + d.getMinutes();

const formatMinutesHHMM = (mins) => {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
};

const minToPercent = (mins) => {
  const clamped = Math.max(DAY_START_MIN, Math.min(DAY_END_MIN, mins));
  return ((clamped - DAY_START_MIN) / TOTAL_DAY_MIN) * 100;
};

/**
 * Splits a [startMin, endMin] interval around the lunch break (12:30 - 13:30)
 * so the Gantt bar visually respects the lunch break like the reference design.
 */
const splitAroundLunch = (startMin, endMin) => {
  const s = Math.max(DAY_START_MIN, startMin);
  const e = Math.min(DAY_END_MIN, endMin);
  if (e <= s) return [];

  if (e <= LUNCH_START_MIN || s >= LUNCH_END_MIN) {
    return [{ start: s, end: e }];
  }

  const segments = [];
  if (s < LUNCH_START_MIN) {
    segments.push({ start: s, end: LUNCH_START_MIN });
  }
  if (e > LUNCH_END_MIN) {
    segments.push({ start: LUNCH_END_MIN, end: e });
  }
  return segments;
};

const Planner = () => {
  const {
    analystTasks,
    setAnalystTasks,
    dashboardProjects,
    dashboardUsers,
    theme
  } = useApp();

  const { user } = useAuth();
  const isDark = theme === 'DARK' || theme === 'GALAXY';

  const [subTab, setSubTab] = useState('plan'); // 'plan' | 'capacity'
  const [collapsedTaskIds, setCollapsedTaskIds] = useState(() => new Set());
  const toggleTaskExpand = (taskId) => {
    setCollapsedTaskIds(prev => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };
  const [rawUsers, setRawUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [localSort, setLocalSort] = useState('team-asc');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [localFilters, setLocalFilters] = useState({
    teams: [],
    users: [],
    projects: [],
    search: ''
  });
  const [hoveredTask, setHoveredTask] = useState(null);

  const projectColorMap = useMemo(() => {
    const map = {};
    if (dashboardProjects) {
      dashboardProjects.forEach(p => {
        if (!p || !p.color) return;
        const key = (p.key || '').trim().toUpperCase();
        const code = (p.code || '').trim().toUpperCase();
        const name = (p.name || '').trim().toUpperCase();
        const fullName = (p.full_name || '').trim().toUpperCase();
        if (key) map[key] = p.color;
        if (code) map[code] = p.color;
        if (name) map[name] = p.color;
        if (fullName) map[fullName] = p.color;
      });
    }
    return map;
  }, [dashboardProjects]);

  const getProjectColor = (projectName) => {
    const name = (projectName || '').toUpperCase();
    if (projectColorMap[name]) return projectColorMap[name];
    const colors = [
      '#6366f1', '#10b981', '#f43f5e', '#f59e0b', '#3b82f6',
      '#8b5cf6', '#ec4899', '#06b6d4', '#14b8a6', '#f97316'
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  const loadData = async (force = false) => {
    if (!user) return;
    const hasCache = analystTasks && analystTasks.length > 0;
    if (!force && hasCache) {
      // Stale-while-revalidate silently
    } else {
      setIsLoading(true);
    }
    try {
      const [usersList, rawTasks] = await Promise.all([
        fetchUsers(true),
        fetchPersonalSpaceData(user, 50000)
      ]);

      setRawUsers(usersList || []);

      const uMap = {};
      const tMap = {};
      usersList.forEach(u => {
        if (u.id) {
          uMap[u.id] = u.name;
          uMap[u.id.toLowerCase()] = u.name;
          tMap[u.id] = u.team;
          tMap[u.id.toLowerCase()] = u.team;
        }
        if (u.email) {
          uMap[u.email.toLowerCase()] = u.name;
          tMap[u.email.toLowerCase()] = u.team;
        }
      });

      const processed = processTaskData(rawTasks, uMap, tMap);
      setAnalystTasks(processed);
    } catch (err) {
      console.error('Failed to load planner data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  // Filter tasks for the selected date & resolve start/end/duration
  const dayTasks = useMemo(() => {
    if (!analystTasks || analystTasks.length === 0) return [];
    const targetStart = startOfDay(selectedDate);
    const targetEnd = endOfDay(selectedDate);

    return analystTasks
      .map(t => {
        const startObj = t.date_start || t.date_started || t.created_at;
        if (!startObj || isNaN(startObj.getTime())) return null;

        let endObj = t.date_end || t.date_complete;
        if (!endObj || isNaN(endObj.getTime()) || endObj <= startObj) {
          const plannedHrs = Number(t.hours_planned) > 0 ? Number(t.hours_planned) : 1;
          endObj = new Date(startObj.getTime() + plannedHrs * 3600 * 1000);
        }

        // Check if task belongs to selectedDate (starts on selectedDate, or spans across selectedDate)
        const startsToday = isSameDay(startObj, selectedDate);
        const spansToday = startObj <= targetEnd && endObj >= targetStart;
        if (!startsToday && !spansToday) return null;

        let startMin = startsToday ? toMinutesOfDay(startObj) : DAY_START_MIN;
        let endMin = isSameDay(endObj, selectedDate) ? toMinutesOfDay(endObj) : DAY_END_MIN;

        // If DB stored midnight 00:00 (date-only), default to 09:00 + planned hours
        if (startMin === 0 && (endMin === 0 || endMin === DAY_END_MIN)) {
          startMin = 9 * 60;
          const hrs = Number(t.hours_planned) > 0 ? Number(t.hours_planned) : 1;
          endMin = Math.min(DAY_END_MIN, startMin + hrs * 60);
        }

        if (endMin <= startMin) {
          const hrs = Number(t.hours_planned) > 0 ? Number(t.hours_planned) : 1;
          endMin = Math.min(DAY_END_MIN, startMin + hrs * 60);
        }

        const rawDiffHours = Math.max(0, calcWorkingMinutesOnDate(startObj, endObj, selectedDate) / 60);
        const plannedTotal = Number(t.hours_planned) > 0 ? Number(t.hours_planned) : 0;
        const displayHours = isSameDay(startObj, endObj)
          ? (plannedTotal > 0 ? plannedTotal : Number(rawDiffHours.toFixed(2)))
          : (plannedTotal > 0 ? calcDayShareHours(startObj, endObj, plannedTotal, selectedDate) : Number(rawDiffHours.toFixed(2)));

        const rawUserHours = Number(t.hours_complete) > 0
          ? Number(t.hours_complete)
          : (t.t2 > 0 ? Number((t.t2 / 60).toFixed(2)) : 0);
        const actStart = t.date_started && !isNaN(t.date_started.getTime()) ? t.date_started : startObj;
        const actEnd = t.date_complete && !isNaN(t.date_complete.getTime()) ? t.date_complete : endObj;
        const userHours = isSameDay(actStart, actEnd)
          ? rawUserHours
          : calcDayShareHours(actStart, actEnd, rawUserHours, selectedDate);
        const userEndMin = userHours > 0 ? advanceWorkingMinutes(startMin, userHours * 60) : startMin;

        const startTimeDisplay = toMinutesOfDay(startObj) === 0 ? formatMinutesHHMM(startMin) : formatMinutesHHMM(toMinutesOfDay(startObj));
        const endTimeDisplay = toMinutesOfDay(endObj) === 0 ? formatMinutesHHMM(endMin) : formatMinutesHHMM(toMinutesOfDay(endObj));

        return {
          ...t,
          _startMin: startMin,
          _endMin: endMin,
          _userEndMin: userEndMin,
          _userHours: Number(userHours.toFixed(2)),
          _startDateLabel: format(startObj, 'dd.MM'),
          _startLabel: startTimeDisplay,
          _endDateLabel: format(endObj, 'dd.MM'),
          _endLabel: endTimeDisplay,
          _isEndToday: isSameDay(endObj, new Date()),
          _userEndLabel: userHours > 0 ? formatMinutesHHMM(userEndMin) : '-',
          _timeValue: Number(displayHours.toFixed(2)),
          _team: (t.team || 'UNASSIGNED TEAM').toUpperCase(),
          _createdBy: (t.createdBy || 'UNKNOWN').toUpperCase(),
          _project: (t.project || 'UNASSIGNED').toUpperCase()
        };
      })
      .filter(Boolean);
  }, [analystTasks, selectedDate]);

  // Filter dropdown options
  const filterOptions = useMemo(() => {
    const teams = new Set();
    const projects = new Set();
    const creators = new Set();

    dayTasks.forEach(t => {
      if (t._team) teams.add(t._team);
      if (t._project) projects.add(t._project);
      if (t._createdBy) creators.add(t._createdBy);
    });

    const activeUsers = (rawUsers && rawUsers.length > 0 ? rawUsers : dashboardUsers) || [];
    activeUsers.forEach(u => {
      if (!u || !u.team) return;
      const tName = u.team.toString().trim().toUpperCase();
      if (tName && tName !== 'MANAGER' && !tName.includes('MANAGEMENT')) {
        teams.add(tName);
      }
    });

    return {
      teams: Array.from(teams).sort().map(v => ({ value: v, label: v })),
      projects: Array.from(projects).sort().map(v => ({ value: v, label: v })),
      users: Array.from(creators).sort().map(v => ({ value: v, label: v }))
    };
  }, [dayTasks, rawUsers, dashboardUsers]);

  // Apply toolbar filters & sort
  const filteredTasks = useMemo(() => {
    const q = (localFilters.search || '').trim().toLowerCase();
    return dayTasks
      .filter(t => {
        if (hideCompleted && isTaskCompleted(t)) return false;
        if (localFilters.teams.length > 0 && !localFilters.teams.includes(t._team)) return false;
        if (localFilters.projects.length > 0 && !localFilters.projects.includes(t._project)) return false;
        if (localFilters.users.length > 0 && !localFilters.users.includes(t._createdBy)) return false;
        if (q) {
          const hay = `${t._team} ${t._createdBy} ${t._project} ${t.taskName} ${t.userName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (localSort === 'team-desc') return b._team.localeCompare(a._team) || a._startMin - b._startMin;
        if (localSort === 'creator-asc') return a._createdBy.localeCompare(b._createdBy) || a._startMin - b._startMin;
        if (localSort === 'project-asc') return a._project.localeCompare(b._project) || a._startMin - b._startMin;
        if (localSort === 'start-asc') return a._startMin - b._startMin;
        if (localSort === 'start-desc') return b._startMin - a._startMin;
        // Default: team-asc -> createdBy -> project -> startMin
        return (
          a._team.localeCompare(b._team) ||
          a._createdBy.localeCompare(b._createdBy) ||
          a._project.localeCompare(b._project) ||
          a._startMin - b._startMin
        );
      });
  }, [dayTasks, localFilters, localSort, hideCompleted]);

  // Build parent-child tree across filteredTasks, then group roots by TEAM -> CREATE BY -> PROJECT
  // and compute rowSpan counts on consecutive visible rows.
  const flatRows = useMemo(() => {
    const byId = new Map();
    const childrenMap = new Map();

    filteredTasks.forEach(t => {
      if (t.id) byId.set(t.id, t);
    });

    const roots = [];
    filteredTasks.forEach(t => {
      if (t.parent_id && t.parent_id !== t.id && byId.has(t.parent_id)) {
        if (!childrenMap.has(t.parent_id)) childrenMap.set(t.parent_id, []);
        childrenMap.get(t.parent_id).push(t);
      } else {
        roots.push(t);
      }
    });

    const teamMap = new Map();
    roots.forEach(task => {
      if (!teamMap.has(task._team)) teamMap.set(task._team, new Map());
      const creatorMap = teamMap.get(task._team);

      if (!creatorMap.has(task._createdBy)) creatorMap.set(task._createdBy, new Map());
      const projectMap = creatorMap.get(task._createdBy);

      if (!projectMap.has(task._project)) projectMap.set(task._project, []);
      projectMap.get(task._project).push(task);
    });

    const visibleNodes = [];
    const appendTree = (node, depth, rootCreator, visited = new Set()) => {
      if (visited.has(node.id)) return;
      visited.add(node.id);
      const children = childrenMap.get(node.id) || [];
      const isCollapsed = node.id ? collapsedTaskIds.has(node.id) : false;
      visibleNodes.push({
        task: node,
        depth,
        rootCreator,
        hasChildren: children.length > 0,
        childCount: children.length,
        isCollapsed
      });
      if (!isCollapsed) {
        children.forEach(child => appendTree(child, depth + 1, rootCreator, visited));
      }
    };

    teamMap.forEach((creatorMap) => {
      creatorMap.forEach((projectMap) => {
        projectMap.forEach((rootList) => {
          rootList.forEach(rootTask => appendTree(rootTask, 0, rootTask._createdBy));
        });
      });
    });

    const rows = visibleNodes.map((item, idx) => ({
      ...item,
      palette: BAR_PALETTE[idx % BAR_PALETTE.length],
      teamName: item.task._team,
      parentCreatorName: item.rootCreator,
      creatorName: item.task._createdBy,
      projectName: item.task._project,
      teamRowSpan: 0,
      parentCreatorRowSpan: 0,
      creatorRowSpan: 0,
      projectRowSpan: 0
    }));

    // Compute rowSpans on consecutive rows with matching team / parentCreator / creator / project
    let i = 0;
    while (i < rows.length) {
      let tEnd = i + 1;
      while (tEnd < rows.length && rows[tEnd].teamName === rows[i].teamName) tEnd++;
      rows[i].teamRowSpan = tEnd - i;

      let p = i;
      while (p < tEnd) {
        let pcEnd = p + 1;
        while (pcEnd < tEnd && rows[pcEnd].parentCreatorName === rows[p].parentCreatorName) pcEnd++;
        rows[p].parentCreatorRowSpan = pcEnd - p;

        let j = p;
        while (j < pcEnd) {
          let cEnd = j + 1;
          while (cEnd < pcEnd && rows[cEnd].creatorName === rows[j].creatorName) cEnd++;
          rows[j].creatorRowSpan = cEnd - j;

          let k = j;
          while (k < cEnd) {
            let pEnd = k + 1;
            while (pEnd < cEnd && rows[pEnd].projectName === rows[k].projectName) pEnd++;
            rows[k].projectRowSpan = pEnd - k;
            k = pEnd;
          }
          j = cEnd;
        }
        p = pcEnd;
      }
      i = tEnd;
    }

    return rows;
  }, [filteredTasks, collapsedTaskIds]);

  const childTaskIdsInFiltered = useMemo(() => {
    const ids = new Set();
    const filteredIds = new Set(filteredTasks.map(t => t.id).filter(Boolean));
    filteredTasks.forEach(t => {
      if (t.parent_id && t.parent_id !== t.id && filteredIds.has(t.parent_id)) {
        ids.add(t.id);
      }
    });
    return ids;
  }, [filteredTasks]);

  const stats = useMemo(() => {
    const totalHours = filteredTasks.reduce((sum, t) => {
      if (t.id && childTaskIdsInFiltered.has(t.id)) return sum;
      return sum + (t._timeValue || 0);
    }, 0);
    const teams = new Set(filteredTasks.map(t => t._team)).size;
    return {
      totalHours: totalHours.toFixed(2),
      totalTasks: filteredTasks.length,
      totalTeams: teams
    };
  }, [filteredTasks, childTaskIdsInFiltered]);

  // Capacity Report calculation per Team (Member count * 8h vs Time Plan)
  const capacityData = useMemo(() => {
    const activeUsers = (rawUsers && rawUsers.length > 0 ? rawUsers : dashboardUsers) || [];
    const teamMembers = new Map();

    activeUsers.forEach(u => {
      if (!u) return;
      const nm = (u.name || '').toString().toLowerCase().trim();
      if (nm === 'tam phan' || nm === 'tâm phan') return;
      const tName = (u.team || 'UNASSIGNED TEAM').toString().trim().toUpperCase();
      if (!teamMembers.has(tName)) teamMembers.set(tName, new Set());
      const uName = (u.name || u.email || u.id || '').toString().trim();
      if (uName) teamMembers.get(tName).add(uName);
    });

    const teamStats = new Map();

    // Seed from active users so teams with 0 tasks today still appear
    teamMembers.forEach((membersSet, tName) => {
      teamStats.set(tName, {
        team: tName,
        members: Array.from(membersSet),
        memberCount: membersSet.size,
        capacityHours: membersSet.size * 8,
        planHours: 0,
        userHours: 0,
        taskCount: 0
      });
    });

    // Aggregate tasks on selectedDate (respecting project/creator/search filters)
    filteredTasks.forEach(t => {
      const tName = t._team || 'UNASSIGNED TEAM';
      if (!teamStats.has(tName)) {
        teamStats.set(tName, {
          team: tName,
          members: [],
          memberCount: 0,
          capacityHours: 0,
          planHours: 0,
          userHours: 0,
          taskCount: 0
        });
      }
      const entry = teamStats.get(tName);
      if (!t.id || !childTaskIdsInFiltered.has(t.id)) {
        entry.planHours += t._timeValue || 0;
      }
      entry.userHours += t._userHours || 0;
      entry.taskCount += 1;
      if (t.userName && t.userName !== 'UNKNOWN' && !entry.members.includes(t.userName)) {
        // Only infer member count if team had no user records in APEX_User
        if (!teamMembers.has(tName)) {
          entry.members.push(t.userName);
          entry.memberCount = entry.members.length;
          entry.capacityHours = entry.memberCount * 8;
        }
      }
    });

    const q = (localFilters.search || '').trim().toLowerCase();
    let rows = Array.from(teamStats.values()).filter(r => {
      if (localFilters.teams.length > 0 && !localFilters.teams.includes(r.team)) return false;
      if (q) {
        const hay = `${r.team} ${r.members.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      // Hide MANAGER and empty UNASSIGNED TEAM
      if (r.team === 'MANAGER' || r.team.includes('MANAGEMENT')) return false;
      if (r.team === 'UNASSIGNED TEAM' && r.memberCount === 0 && r.taskCount === 0) return false;
      return true;
    });

    rows = rows.map(r => {
      const remainingHours = r.capacityHours - r.planHours;
      const utilizationPct = r.capacityHours > 0 ? (r.planHours / r.capacityHours) * 100 : 0;
      return {
        ...r,
        remainingHours,
        utilizationPct
      };
    });

    rows.sort((a, b) => {
      if (localSort === 'team-desc') return b.team.localeCompare(a.team);
      return a.team.localeCompare(b.team);
    });

    const totals = rows.reduce(
      (acc, r) => {
        acc.memberCount += r.memberCount;
        acc.capacityHours += r.capacityHours;
        acc.planHours += r.planHours;
        acc.userHours += r.userHours;
        acc.taskCount += r.taskCount;
        return acc;
      },
      { memberCount: 0, capacityHours: 0, planHours: 0, userHours: 0, taskCount: 0 }
    );
    totals.remainingHours = totals.capacityHours - totals.planHours;
    totals.utilizationPct = totals.capacityHours > 0 ? (totals.planHours / totals.capacityHours) * 100 : 0;

    return { rows, totals };
  }, [rawUsers, dashboardUsers, filteredTasks, childTaskIdsInFiltered, localFilters.team, localFilters.search, localSort]);

  const formattedDateInput = format(selectedDate, 'yyyy-MM-dd');

  return (
    <div className="tab-personal w-full h-full flex flex-col gap-[6px] animate-in fade-in duration-700 overflow-hidden">
      {/* Sticky Header + Filter Wrapper (Matches PersonalSpace) */}
      <div className="shrink-0 z-[40] w-full flex flex-col gap-[6px] pb-1 pt-0" style={{ background: 'var(--bg-main, #0f172a)' }}>
        <div className="personal-header-card">
          <div className="flex items-center gap-[12px] overflow-x-auto custom-scrollbar py-[4px] flex-nowrap">
            {/* Sub-tab Switcher (Matches PersonalSpace PillSwitcher) */}
            <PillSwitcher
              options={[
                { id: 'plan', label: 'PLAN', icon: <GanttIcon /> },
                { id: 'capacity', label: 'BÁO CÁO CAPACITY', icon: <PerformanceIcon /> }
              ]}
              value={subTab}
              onChange={setSubTab}
              type="icon"
              size="md"
            />

            {/* Search Input */}
            <div className="flex-1 min-w-[200px] px-2">
              <NeumorphicSearch
                value={localFilters.search}
                onChange={(e) => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                placeholder="Search team, creator, project, task..."
              />
            </div>

            <div className="flex items-center justify-center shrink-0 w-[46px] h-[46px]">
              <Filter size={22} className="text-[#4f46e5] fill-[#4f46e5] drop-shadow-[0_0_8px_rgba(79,70,229,0.4)]" />
            </div>

            <NeumorphicMultiDropdown
              values={localFilters.teams}
              onChange={(vals) => setLocalFilters(prev => ({ ...prev, teams: vals }))}
              options={filterOptions.teams}
              defaultLabel="TEAMS"
              allLabel="ALL TEAMS"
              className="min-w-[150px] shrink-0"
            />

            <NeumorphicMultiDropdown
              values={localFilters.projects}
              onChange={(vals) => setLocalFilters(prev => ({ ...prev, projects: vals }))}
              options={filterOptions.projects}
              defaultLabel="PROJECTS"
              allLabel="ALL PROJECTS"
              className="min-w-[150px] shrink-0"
            />

            <NeumorphicMultiDropdown
              values={localFilters.users}
              onChange={(vals) => setLocalFilters(prev => ({ ...prev, users: vals }))}
              options={filterOptions.users}
              defaultLabel="CREATE BY"
              allLabel="ALL CREATE BY"
              className="min-w-[150px] shrink-0"
            />

            <button
              onClick={() => setLocalFilters({ teams: [], users: [], projects: [], search: '' })}
              className={`w-[60px] h-[46px] flex items-center justify-center text-[14px] font-bold rounded-xl transition-all shrink-0 border ${
                isDark
                  ? 'bg-slate-800 text-indigo-400 hover:bg-slate-700 border-slate-700 shadow-[4px_4px_10px_#0f172a,-4px_-4px_10px_#334155]'
                  : 'bg-white text-[#4f46e5] hover:bg-slate-50 border-white/50 shadow-[4px_4px_10px_rgba(163,177,198,0.4),-4px_-4px_10px_rgba(255,255,255,1)]'
              }`}
            >
              Clear
            </button>

            <button
              type="button"
              onClick={() => setHideCompleted(prev => !prev)}
              style={{ paddingLeft: '12px', paddingRight: '12px' }}
              title="Bật/tắt ẩn các task đã hoàn thành"
              className={`h-[46px] flex items-center justify-center gap-2 text-[13px] font-bold rounded-xl transition-all shrink-0 border whitespace-nowrap cursor-pointer ${
                hideCompleted
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                  : isDark
                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700 border-slate-700 shadow-[4px_4px_10px_#0f172a,-4px_-4px_10px_#334155]'
                  : 'bg-white text-slate-700 hover:bg-slate-50 border-white/50 shadow-[4px_4px_10px_rgba(163,177,198,0.4),-4px_-4px_10px_rgba(255,255,255,1)]'
              }`}
            >
              <EyeOff size={15} />
              <span>Ẩn đã xong</span>
            </button>

            <div className="flex items-center shrink-0 border-l border-r border-[var(--border)] px-3 mx-1">
              <NeumorphicDropdown
                icon={ArrowUpDown}
                value={localSort}
                onChange={e => setLocalSort(e.target.value)}
                options={[
                  { value: 'team-asc', label: 'Team A→Z' },
                  { value: 'team-desc', label: 'Team Z→A' },
                  { value: 'creator-asc', label: 'Create By A→Z' },
                  { value: 'project-asc', label: 'Project A→Z' },
                  { value: 'start-asc', label: 'Start ↑ Earliest' },
                  { value: 'start-desc', label: 'Start ↓ Latest' }
                ]}
                defaultLabel="Sort By..."
                className="min-w-[165px]"
              />
            </div>

            {/* Sync Button */}
            <div className={`flex items-center p-[3px] backdrop-blur-md rounded-xl shadow-inner shrink-0 ml-auto ${
              isDark ? 'bg-slate-950/80 border border-slate-800' : 'bg-slate-200/50 border border-white/20'
            }`}>
              <button
                onClick={() => loadData(true)}
                className="flex items-center gap-3 h-[28px] px-5 text-[14px] font-black uppercase tracking-widest transition-colors sync-btn"
                title="Force Sync with Supabase"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                <span className="ml-1">Sync</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="px-[10px] flex-1 min-h-0 flex flex-col gap-[6px] overflow-hidden pb-2">
        {/* Stats & Date Navigation Bar */}
        <div className="personal-stats-bar relative z-[38] shrink-0">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between stats-summary-bar gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] shadow-sm">
                <Clock size={14} className="text-indigo-500" />
                <span className="text-[13px] font-black text-[var(--text-muted)] uppercase tracking-widest">Total Hours:</span>
                <span className="text-[14px] font-black stat-val-hours">{stats.totalHours}h</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] shadow-sm">
                <Layers size={14} className="text-emerald-500" />
                <span className="text-[13px] font-black text-[var(--text-muted)] uppercase tracking-widest">Tasks:</span>
                <span className="text-[14px] font-black stat-val-tasks">{stats.totalTasks}</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] shadow-sm">
                <Users size={14} className="text-sky-500" />
                <span className="text-[13px] font-black text-[var(--text-muted)] uppercase tracking-widest">Teams:</span>
                <span className="text-[14px] font-black text-[var(--text-main)]">{stats.totalTeams}</span>
              </div>
            </div>

            {/* Date Navigation */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedDate(prev => subDays(prev, 1))}
                className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-indigo-500/10 text-[var(--text-main)] transition-colors"
                title="Previous Day"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={() => setSelectedDate(new Date())}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-indigo-500/10 text-[12px] font-black uppercase tracking-wider text-indigo-500 transition-colors"
              >
                Today
              </button>
              <input
                type="date"
                value={formattedDateInput}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(new Date(`${e.target.value}T00:00:00`));
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] text-[13px] font-bold text-[var(--text-main)] outline-none"
              />
              <button
                onClick={() => setSelectedDate(prev => addDays(prev, 1))}
                className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-indigo-500/10 text-[var(--text-main)] transition-colors"
                title="Next Day"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Main Content Card: Tab 1 (Plan) or Tab 2 (Báo cáo Capacity) */}
        {subTab === 'plan' ? (
        <div className="ocd-card p-0 overflow-hidden bg-[var(--bg-card)] border border-[var(--border)] rounded-[12px] shadow-2xl flex-1 min-h-0 flex flex-col relative">
          <div className="overflow-auto custom-scrollbar flex-1">
            <table className="w-full min-w-[1850px] border-collapse text-left">
              <thead className="sticky top-0 z-30 bg-[var(--bg-surface)] backdrop-blur-md border-b border-[var(--border)]">
                <tr>
                  <th
                    rowSpan={2}
                    className="w-[100px] min-w-[100px] max-w-[100px] px-3 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center sticky z-40 bg-[var(--bg-surface)]"
                    style={{ left: '0px' }}
                  >
                    TEAM
                  </th>
                  <th
                    rowSpan={2}
                    className="w-[125px] min-w-[125px] max-w-[125px] px-2 py-2.5 text-[13px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center sticky z-40 bg-[var(--bg-surface)]"
                    style={{ left: '100px' }}
                  >
                    CREATE BY CHA
                  </th>
                  <th
                    rowSpan={2}
                    className="w-[125px] min-w-[125px] max-w-[125px] px-2 py-2.5 text-[13px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center sticky z-40 bg-[var(--bg-surface)]"
                    style={{ left: '225px' }}
                  >
                    CREATE BY CON
                  </th>
                  <th
                    rowSpan={2}
                    className="w-[115px] min-w-[115px] max-w-[115px] px-3 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center sticky z-40 bg-[var(--bg-surface)] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.15)]"
                    style={{ left: '350px' }}
                  >
                    PROJECT
                  </th>
                  <th rowSpan={2} className="w-[210px] px-3 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    TASK NAME
                  </th>
                  <th rowSpan={2} className="w-[115px] px-2 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-muted)] border-r border-[var(--border)] text-center">
                    MEMBER
                  </th>
                  <th rowSpan={2} className="w-[68px] px-2 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    START
                  </th>
                  <th rowSpan={2} className="w-[68px] px-2 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    END
                  </th>
                  <th rowSpan={2} className="w-[60px] px-2 py-2.5 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    TIME
                  </th>
                  <th className="min-w-[950px] px-3 py-1.5 text-[14px] font-bold uppercase tracking-widest text-[var(--text-main)] text-center border-b border-[var(--border)]">
                    GANTT · {format(selectedDate, 'EEEE, dd/MM/yyyy')}
                  </th>
                </tr>

                {/* Gantt Timeline Scale Row */}
                <tr>
                  <th className="p-0 relative h-[28px] bg-[var(--bg-card)]">
                    {/* Morning Buffer 08:30 - 09:00 */}
                    <div
                      className="absolute top-0 bottom-0 bg-sky-500/10 pointer-events-none"
                      style={{
                        left: '0%',
                        width: `${minToPercent(MORNING_BUFFER_END)}%`
                      }}
                    />
                    {/* Lunch Break 12:30 - 13:30 */}
                    <div
                      className="absolute top-0 bottom-0 bg-sky-500/15 pointer-events-none"
                      style={{
                        left: `${minToPercent(LUNCH_START_MIN)}%`,
                        width: `${minToPercent(LUNCH_END_MIN) - minToPercent(LUNCH_START_MIN)}%`
                      }}
                    />

                    {TIMELINE_TICKS.map((tick, idx) => {
                      const leftPct = minToPercent(tick.min);
                      const isFirst = idx === 0;
                      const isLast = idx === TIMELINE_TICKS.length - 1;
                      return (
                        <div
                          key={tick.min}
                          className="absolute top-0 bottom-0 flex flex-col justify-end pb-1 pointer-events-none"
                          style={{
                            left: `${leftPct}%`,
                            transform: isFirst ? 'translateX(4px)' : isLast ? 'translateX(-100%)' : 'translateX(-50%)'
                          }}
                        >
                          <span className={`text-[10px] font-bold whitespace-nowrap px-1 ${
                            tick.isMajor ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] opacity-75'
                          }`}>
                            {tick.label}
                          </span>
                        </div>
                      );
                    })}
                  </th>
                </tr>
              </thead>

              <tbody>
                {isLoading && flatRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-16 text-center text-sm font-semibold text-[var(--text-muted)]">
                      Loading planner data from Supabase...
                    </td>
                  </tr>
                ) : flatRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-16 text-center text-sm font-semibold text-[var(--text-muted)]">
                      No tasks found for {format(selectedDate, 'dd/MM/yyyy')}. Try another date or clear filters.
                    </td>
                  </tr>
                ) : (
                  flatRows.map((row, idx) => {
                    const { task, palette, teamName, teamRowSpan, parentCreatorName, parentCreatorRowSpan, creatorName, creatorRowSpan, projectName, projectRowSpan } = row;
                    const completed = isTaskCompleted(task);
                    const barStyle = completed ? COMPLETED_BAR_STYLE : palette;
                    const segments = splitAroundLunch(task._startMin, task._endMin);
                    const startLeftPct = minToPercent(task._startMin);
                    const projColor = getProjectColor(projectName);
                    const completedCellClass = completed
                      ? 'bg-slate-200/70 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                      : '';

                    return (
                      <tr
                        key={task.id || idx}
                        className="border-b border-[var(--border)] hover:bg-indigo-500/[0.04] transition-colors h-[54px]"
                      >
                        {teamRowSpan > 0 && (
                          <td
                            rowSpan={teamRowSpan}
                            className="w-[100px] min-w-[100px] max-w-[100px] px-3 py-2 text-[14px] font-normal text-center align-middle border-r border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-main)] sticky z-[25]"
                            style={{ left: '0px' }}
                          >
                            {teamName}
                          </td>
                        )}

                        {parentCreatorRowSpan > 0 && (
                          <td
                            rowSpan={parentCreatorRowSpan}
                            className="w-[125px] min-w-[125px] max-w-[125px] px-2 py-2 text-[13px] font-normal text-center align-middle border-r border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-main)] sticky z-[25]"
                            style={{ left: '100px' }}
                          >
                            {parentCreatorName}
                          </td>
                        )}

                        {creatorRowSpan > 0 && (
                          <td
                            rowSpan={creatorRowSpan}
                            className="w-[125px] min-w-[125px] max-w-[125px] px-2 py-2 text-[13px] font-normal text-center align-middle border-r border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-main)] sticky z-[25]"
                            style={{ left: '225px' }}
                          >
                            {creatorName}
                          </td>
                        )}

                        {projectRowSpan > 0 && (
                          <td
                            rowSpan={projectRowSpan}
                            className="w-[115px] min-w-[115px] max-w-[115px] px-3 py-2 text-[14px] font-normal text-center align-middle border-r border-[var(--border)] bg-[var(--bg-card)] sticky z-[25] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.12)]"
                            style={{ left: '350px', color: projColor }}
                          >
                            {projectName}
                          </td>
                        )}

                        <td
                          className={`py-1.5 text-[14px] font-normal border-r border-[var(--border)] max-w-[230px] ${completedCellClass || 'text-[var(--text-main)]'}`}
                          style={{ paddingLeft: `${10 + (row.depth || 0) * 16}px`, paddingRight: '10px' }}
                          title={task.taskName}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {row.depth > 0 && (
                              <span className="text-[var(--text-muted)] opacity-60 text-xs shrink-0 select-none">└</span>
                            )}
                            {row.hasChildren && (
                              <button
                                type="button"
                                onClick={() => toggleTaskExpand(task.id)}
                                className="w-4 h-4 rounded flex items-center justify-center hover:bg-indigo-500/15 text-[var(--text-muted)] hover:text-indigo-500 shrink-0 transition-colors cursor-pointer"
                                title={row.isCollapsed ? 'Mở rộng task con' : 'Thu gọn task con'}
                              >
                                {row.isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                              </button>
                            )}
                            <span className={`truncate ${row.hasChildren ? 'font-semibold' : ''}`}>
                              {task.taskName}
                            </span>
                            {row.hasChildren && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-500/10 text-indigo-500 shrink-0">
                                {row.childCount}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className={`px-2 py-1.5 text-[14px] font-normal text-center border-r border-[var(--border)] truncate max-w-[115px] ${completedCellClass || 'text-[var(--text-muted)]'}`} title={task.userName}>
                          {task.userName}
                        </td>

                        <td className={`px-2 py-1 text-[14px] font-normal text-center border-r border-[var(--border)] tabular-nums leading-tight ${completed ? 'bg-slate-200/70 dark:bg-slate-800/70' : ''} text-black dark:text-slate-100`}>
                          <div className="flex flex-col items-center justify-center">
                            <span>{task._startDateLabel}</span>
                            <span>{task._startLabel}</span>
                          </div>
                        </td>

                        <td className={`px-2 py-1 text-[14px] font-normal text-center border-r border-[var(--border)] tabular-nums leading-tight ${completed ? 'bg-slate-200/70 dark:bg-slate-800/70' : ''} ${task._isEndToday ? 'text-black dark:text-slate-100' : 'text-red-500'}`}>
                          <div className="flex flex-col items-center justify-center">
                            <span>{task._endDateLabel}</span>
                            <span>{task._endLabel}</span>
                          </div>
                        </td>

                        <td
                          className={`px-2 py-1.5 text-[14px] text-center border-r border-[var(--border)] tabular-nums ${
                            row.depth > 0
                              ? 'font-normal text-[var(--text-muted)] opacity-40'
                              : completedCellClass || 'font-bold text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {task._timeValue}
                        </td>

                        {/* Gantt Cell */}
                        <td className={`p-0 relative h-[54px] align-middle ${completed ? 'bg-slate-200/40 dark:bg-slate-800/40' : ''}`}>
                          {/* Morning Buffer 08:30 - 09:00 */}
                          <div
                            className="absolute top-0 bottom-0 bg-sky-500/10 pointer-events-none"
                            style={{
                              left: '0%',
                              width: `${minToPercent(MORNING_BUFFER_END)}%`
                            }}
                          />
                          {/* Lunch Break 12:30 - 13:30 */}
                          <div
                            className="absolute top-0 bottom-0 bg-sky-500/15 pointer-events-none"
                            style={{
                              left: `${minToPercent(LUNCH_START_MIN)}%`,
                              width: `${minToPercent(LUNCH_END_MIN) - minToPercent(LUNCH_START_MIN)}%`
                            }}
                          />

                          {/* Vertical Grid Lines */}
                          {TIMELINE_TICKS.map(tick => (
                            <div
                              key={tick.min}
                              className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                                tick.isMajor ? 'border-[var(--border)] opacity-80' : 'border-[var(--border)] border-dashed opacity-40'
                              }`}
                              style={{ left: `${minToPercent(tick.min)}%` }}
                            />
                          ))}

                          {/* Start Time Dashed Marker Line + Top Arrow */}
                          <div
                            className="absolute top-0 bottom-0 pointer-events-none z-10"
                            style={{
                              left: `${startLeftPct}%`,
                              borderLeft: `1.5px dashed ${barStyle.marker}`
                            }}
                          >
                            <div
                              className="w-0 h-0 -ml-[4.5px]"
                              style={{
                                borderLeft: '4px solid transparent',
                                borderRight: '4px solid transparent',
                                borderTop: `5px solid ${barStyle.marker}`
                              }}
                            />
                          </div>

                          {/* Task Gantt Bar Segments: Plan (light), User Time (dark), Overrun (red cross-hatch) */}
                          {(() => {
                            const hasUserTime = task._userHours > 0 && task._userEndMin > task._startMin;
                            const userCoveredEnd = hasUserTime ? Math.min(task._endMin, task._userEndMin) : task._startMin;
                            const isOverrun = hasUserTime && task._userEndMin > task._endMin;

                            const planSegments = splitAroundLunch(task._startMin, task._endMin);
                            const userSegments = hasUserTime ? splitAroundLunch(task._startMin, userCoveredEnd) : [];
                            const overrunSegments = isOverrun ? splitAroundLunch(task._endMin, task._userEndMin) : [];

                            const tooltipText = `${projectName} · ${task.taskName} | Plan: ${task._startLabel}-${task._endLabel} (${task._timeValue}h)${hasUserTime ? ` | User: ${task._userHours}h (${task._userEndLabel})` : ''}${isOverrun ? ' [Vượt Plan]' : ''}${completed ? ' [Completed]' : ''}`;

                            return (
                              <>
                                {/* 1. Plan Time (Light background + border) */}
                                {planSegments.map((seg, sIdx) => {
                                  const leftPct = minToPercent(seg.start);
                                  const widthPct = Math.max(1.2, minToPercent(seg.end) - leftPct);
                                  return (
                                    <div
                                      key={`plan-${sIdx}`}
                                      onMouseEnter={() => setHoveredTask(task)}
                                      onMouseLeave={() => setHoveredTask(null)}
                                      className={`absolute top-[8px] bottom-[8px] rounded-[6px] border-2 ${barStyle.lightBg} ${barStyle.border} cursor-pointer shadow-sm transition-all z-[15]`}
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                      title={tooltipText}
                                    />
                                  );
                                })}

                                {/* 2. User Time within Plan (Darker fill) */}
                                {userSegments.map((seg, sIdx) => {
                                  const leftPct = minToPercent(seg.start);
                                  const widthPct = Math.max(1.0, minToPercent(seg.end) - leftPct);
                                  return (
                                    <div
                                      key={`user-${sIdx}`}
                                      onMouseEnter={() => setHoveredTask(task)}
                                      onMouseLeave={() => setHoveredTask(null)}
                                      className={`absolute top-[8px] bottom-[8px] rounded-l-[6px] border-2 ${barStyle.darkBg} ${barStyle.border} cursor-pointer transition-all z-[18]`}
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                      title={tooltipText}
                                    />
                                  );
                                })}

                                {/* 3. Overrun (> Plan Time): Red Cross-Hatch Caro + Red Border */}
                                {overrunSegments.map((seg, sIdx) => {
                                  const leftPct = minToPercent(seg.start);
                                  const widthPct = Math.max(1.0, minToPercent(seg.end) - leftPct);
                                  return (
                                    <div
                                      key={`over-${sIdx}`}
                                      onMouseEnter={() => setHoveredTask(task)}
                                      onMouseLeave={() => setHoveredTask(null)}
                                      className="absolute top-[8px] bottom-[8px] rounded-r-[6px] border-2 cursor-pointer transition-all z-[19]"
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%`, ...OVERRUN_HATCH_STYLE }}
                                      title={tooltipText}
                                    />
                                  );
                                })}

                                {/* 4. Task Name Label centered over Plan segments */}
                                {planSegments.map((seg, sIdx) => {
                                  const leftPct = minToPercent(seg.start);
                                  const widthPct = Math.max(1.2, minToPercent(seg.end) - leftPct);
                                  return (
                                    <div
                                      key={`lbl-${sIdx}`}
                                      className={`pointer-events-none absolute top-[8px] bottom-[8px] ${barStyle.text} flex items-center justify-center px-1.5 text-[14px] font-normal truncate z-20`}
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    >
                                      <span className="truncate">{task.taskName}</span>
                                    </div>
                                  );
                                })}
                              </>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Floating Hover Tooltip */}
          {hoveredTask && (
            <div
              className="pointer-events-none fixed bottom-5 right-5 z-50 bg-slate-900/95 text-white border border-indigo-500/40 shadow-2xl text-xs space-y-1 max-w-xs backdrop-blur-md"
              style={{ borderRadius: '5px', padding: '10px' }}
            >
              <div className="font-black text-indigo-300 uppercase tracking-wider">
                {hoveredTask._project} · {hoveredTask._team}
              </div>
              <div className="font-bold text-sm text-white">{hoveredTask.taskName}</div>
              <div className="text-slate-300">
                Create By: <span className="font-semibold text-white">{hoveredTask._createdBy}</span> · Member: <span className="font-semibold text-white">{hoveredTask.userName}</span>
              </div>
              <div className="text-emerald-300 font-bold">
                Plan: {hoveredTask._startLabel} – {hoveredTask._endLabel} ({hoveredTask._timeValue}h)
              </div>
              {hoveredTask._userHours > 0 && (
                <div className={`font-bold ${hoveredTask._userEndMin > hoveredTask._endMin ? 'text-rose-400' : 'text-sky-300'}`}>
                  User Time: {hoveredTask._userHours}h (xong lúc {hoveredTask._userEndLabel})
                  {hoveredTask._userEndMin > hoveredTask._endMin ? ' · Vượt Plan' : ''}
                </div>
              )}
            </div>
          )}
        </div>
        ) : (
        /* Tab 2: Báo cáo Capacity */
        <div className="ocd-card p-0 overflow-hidden bg-[var(--bg-card)] border border-[var(--border)] rounded-[12px] shadow-2xl flex-1 min-h-0 flex flex-col relative">
          <div className="overflow-auto custom-scrollbar flex-1">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead className="sticky top-0 z-30 bg-[var(--bg-surface)] backdrop-blur-md border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    TEAM
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    NHÂN SỰ
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    CAPACITY (8H/NG)
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    TIME PLAN
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    USER TIME
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    CÒN TRỐNG / VƯỢT
                  </th>
                  <th className="px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] border-r border-[var(--border)] text-center">
                    TASKS
                  </th>
                  <th className="min-w-[240px] px-4 py-3 text-[14px] font-bold uppercase tracking-wider text-[var(--text-main)] text-center">
                    TẢI CAPACITY (%)
                  </th>
                </tr>
              </thead>
              <tbody>
                {capacityData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-[14px] text-[var(--text-muted)]">
                      Không có dữ liệu Capacity cho ngày {format(selectedDate, 'dd/MM/yyyy')}.
                    </td>
                  </tr>
                ) : (
                  capacityData.rows.map((row) => {
                    const isOver = row.remainingHours < 0;
                    const pct = Math.min(100, Math.max(0, row.utilizationPct));
                    const barColor =
                      row.utilizationPct > 100
                        ? 'bg-red-500'
                        : row.utilizationPct >= 85
                        ? 'bg-amber-500'
                        : 'bg-emerald-500';

                    return (
                      <tr
                        key={row.team}
                        className="border-b border-[var(--border)] hover:bg-indigo-500/[0.04] transition-colors h-[50px]"
                      >
                        <td className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-[var(--text-main)]">
                          {row.team}
                        </td>
                        <td
                          className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums"
                          title={row.members.join(', ')}
                        >
                          {row.memberCount}
                        </td>
                        <td className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums">
                          {row.capacityHours.toFixed(2)}h
                        </td>
                        <td className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-indigo-500 dark:text-indigo-400 tabular-nums">
                          {row.planHours.toFixed(2)}h
                        </td>
                        <td className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-sky-600 dark:text-sky-400 tabular-nums">
                          {row.userHours.toFixed(2)}h
                        </td>
                        <td
                          className={`px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] tabular-nums ${
                            isOver ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isOver ? `${row.remainingHours.toFixed(2)}h` : `+${row.remainingHours.toFixed(2)}h`}
                        </td>
                        <td className="px-4 py-2 text-[14px] font-normal text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums">
                          {row.taskCount}
                        </td>
                        <td className="px-4 py-2 text-[14px] font-normal">
                          <div className="flex items-center gap-3">
                            <div className="flex-1 h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span
                              className={`w-[58px] text-right tabular-nums ${
                                row.utilizationPct > 100 ? 'text-red-500' : 'text-[var(--text-main)]'
                              }`}
                            >
                              {row.utilizationPct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {capacityData.rows.length > 0 && (
                <tfoot className="sticky bottom-0 z-20 bg-[var(--bg-surface)] border-t-2 border-[var(--border)]">
                  <tr className="h-[50px]">
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-[var(--text-main)] uppercase">
                      TỔNG CỘNG
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums">
                      {capacityData.totals.memberCount}
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums">
                      {capacityData.totals.capacityHours.toFixed(2)}h
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-indigo-500 dark:text-indigo-400 tabular-nums">
                      {capacityData.totals.planHours.toFixed(2)}h
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-sky-600 dark:text-sky-400 tabular-nums">
                      {capacityData.totals.userHours.toFixed(2)}h
                    </td>
                    <td
                      className={`px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] tabular-nums ${
                        capacityData.totals.remainingHours < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {capacityData.totals.remainingHours < 0
                        ? `${capacityData.totals.remainingHours.toFixed(2)}h`
                        : `+${capacityData.totals.remainingHours.toFixed(2)}h`}
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-center border-r border-[var(--border)] text-[var(--text-main)] tabular-nums">
                      {capacityData.totals.taskCount}
                    </td>
                    <td className="px-4 py-2 text-[14px] font-bold text-right text-[var(--text-main)] tabular-nums">
                      {capacityData.totals.utilizationPct.toFixed(1)}%
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export default Planner;
