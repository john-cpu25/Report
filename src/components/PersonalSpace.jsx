import React, { useMemo, useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import UnifiedTable from './CSVProcessor/UnifiedTable';
import { User, Target, TrendingUp, Calendar, CalendarDays, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { fetchPersonalSpaceData, fetchUsers, updateApexTaskReview } from '../services/supabaseService';
import { fetchApexTimesheetData, getCachedApexTimesheetData, subscribeApexTimesheetData } from '../services/apexTimesheetCache';
import { processTaskData } from '../utils/dataProcessor';
import { format, startOfWeek, endOfWeek, getISOWeek } from 'date-fns';
import { usePersonalSpaceEngine } from '../utils/PersonalSpaceEngine';
import TimesheetView from './PersonalSpace/TimesheetView';
import ApexTimesheetView from './PersonalSpace/ApexTimesheetView';
import TotalTimesheetView from './PersonalSpace/TotalTimesheetView';
import PerformanceTimesheetView from './PersonalSpace/PerformanceTimesheetView';
import TimesheetPlusView from './PersonalSpace/TimesheetPlusView';
import ProjectView from './PersonalSpace/ProjectView';
import ProjectTaskNetwork from './PersonalSpace/ProjectTaskNetwork';
import GanttView from './PersonalSpace/GanttView';
import PerformanceView from './PersonalSpace/PerformanceView';
import NeumorphicPersonalSwitcher from './buttons/NeumorphicPersonalSwitcher';
import NeumorphicSearch from './buttons/NeumorphicSearch';
import NeumorphicDropdown from './buttons/NeumorphicDropdown';
import NeumorphicMultiDropdown from './buttons/NeumorphicMultiDropdown';
import { toFilterArray, matchesValueInFilter, matchesUserInFilter } from '../utils/filterUtils';

import MultiWeekPicker from './PersonalSpace/MultiWeekPicker';

import { Filter, ChevronRight, ChevronLeft, ArrowUpDown, ChevronDown, Download } from 'lucide-react';
import { differenceInDays, startOfDay, addDays, isSameDay, isWithinInterval, eachMonthOfInterval, subDays } from 'date-fns';
import { isRecordInTimeRange, filterRecordByDateRange } from '../utils/timeUtils';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { 
  calculateTaskMetrics, 
  formatMinutes, 
  calculateDailyWorkingMinutes 
} from '../utils/performanceEngine';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const TIME_METRICS = [
  { value: 't2', label: 'USER TIME', color: 'text-sky-500 dark:text-sky-400', bg: 'bg-sky-500/10 border-sky-500/30', dot: 'bg-sky-500 dark:bg-sky-400' },
  { value: 't1', label: 'PLAN TIME', color: 'text-emerald-500 dark:text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/30', dot: 'bg-emerald-500 dark:bg-emerald-400' },
  { value: 't5', label: 'REVIEW', color: 'text-rose-500 dark:text-rose-400', bg: 'bg-rose-500/10 border-rose-500/30', dot: 'bg-rose-500 dark:bg-rose-400' }
];

import { CANONICAL_STAFF_NAMES, getCanonicalName, isSameUser } from '../utils/userUtils';

const PersonalSpace = () => {
  const { 
    analystUserMap, 
    analystUserTeamMap, 
    analystTasks, 
    setAnalystTasks,
    setColumnFilters, 
    columnFilters, 
    sortConfig, 
    handleSort,
    dashboardProjects,
    dashboardUsers,
    dashboardLeave,
    theme
  } = useApp();

  const isDark = theme === 'DARK' || theme === 'GALAXY';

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
      '#8b5cf6', '#ec4899', '#06b6d4', '#14b8a6', '#f97316',
      '#ef4444', '#22c55e', '#a855f7', '#eab308', '#0ea5e9',
      '#d946ef', '#f43f5e', '#84cc16', '#06b6d4', '#64748b'
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'daily' | 'project' | 'timesheet' | 'gantt' | 'performance'
  const [manualData, setManualData] = useState(() => {
    const saved = localStorage.getItem('personal_manual_data');
    return saved ? JSON.parse(saved) : {};
  });

  useEffect(() => {
    localStorage.setItem('personal_manual_data', JSON.stringify(manualData));
  }, [manualData]);
  const [localSort, setLocalSort] = useState('date-desc');
  const [expandedProjects, setExpandedProjects] = useState([]);
  const [expandedWeeks, setExpandedWeeks] = useState({});
  const [expandedTeams, setExpandedTeams] = useState({});
  const [currentDate, setCurrentDate] = useState(() => new Date());

  const weekOffset = useMemo(() => {
    const currentMonday = startOfWeek(new Date(), { weekStartsOn: 1 });
    const targetMonday = startOfWeek(currentDate, { weekStartsOn: 1 });
    return Math.round((targetMonday - currentMonday) / (7 * 24 * 60 * 60 * 1000));
  }, [currentDate]);

  const [localMaps, setLocalMaps] = useState({ userMap: {}, teamMap: {} });
  const [selectedTimeMetric, setSelectedTimeMetric] = useState('t2'); // Default to T2 (USER TIME)
  const projectViewRef = useRef(null);
  const totalTimesheetRef = useRef(null);
  const apexTimesheetRef = useRef(null);
  const timesheetPlusRef = useRef(null);
  const performanceRef = useRef(null);
  const performanceTimesheetRef = useRef(null);
  
  // Optimization: Date Filtering
  const [timeRange, setTimeRange] = useState('week'); // 'day' | 'week' | 'month' | 'year' | 'custom'
  
  // Custom Multi-Week Filter State (for timeRange === 'custom')
  const [selectedCustomWeeks, setSelectedCustomWeeks] = useState(() => {
    const saved = localStorage.getItem('personal_custom_weeks');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (e) { /* ignore */ }
    }
    const curr = getISOWeek(new Date());
    return [curr - 2, curr - 1, curr].filter(w => w > 0);
  });

  useEffect(() => {
    localStorage.setItem('personal_custom_weeks', JSON.stringify(selectedCustomWeeks));
  }, [selectedCustomWeeks]);

  // Custom Date Range Filter State (for timeRange === 'date_range', D+)
  const [customDateRange, setCustomDateRange] = useState(() => {
    const saved = localStorage.getItem('personal_custom_date_range');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed?.startDate && parsed?.endDate) return parsed;
      } catch (e) { /* ignore */ }
    }
    const today = new Date();
    const toYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const past = new Date(today);
    past.setDate(today.getDate() - 30);
    return {
      startDate: toYMD(past),
      endDate: toYMD(today)
    };
  });

  useEffect(() => {
    localStorage.setItem('personal_custom_date_range', JSON.stringify(customDateRange));
  }, [customDateRange]);

  // Local Filter States
  const [localFilters, setLocalFilters] = useState({
    team: [],
    user: [],
    project: [],
    search: ''
  });

  const [apexTimesheetCache, setApexTimesheetCache] = useState(() => getCachedApexTimesheetData());

  useEffect(() => {
    const unsub = subscribeApexTimesheetData(data => {
      setApexTimesheetCache(data);
    });
    return () => unsub();
  }, []);

  const timesheetWeeklyStats = useMemo(() => {
    const records = apexTimesheetCache?.timesheetRecords || [];
    const projs = apexTimesheetCache?.apexProjects || [];
    const projMap = {};
    projs.forEach(p => { if (p.id) projMap[p.id] = (p.key || p.name || '').trim().toUpperCase(); });

    const currentWk = getISOWeek(currentDate);
    const currentYr = currentDate.getFullYear();
    const isAustralia = (u) => {
      const loc = (u?.location || '').toString().toLowerCase();
      return loc.includes('aus') || loc.includes('australia');
    };
    const userMap = {};
    (localMaps.rawUsers || []).forEach(u => { if (u.id) userMap[u.id] = u; });
    (apexTimesheetCache?.apexUsers || []).forEach(u => { if (u.id && !userMap[u.id]) userMap[u.id] = u; });

    let total = 0;
    let count = 0;
    records.forEach(r => {
      if (isRecordInTimeRange(r.week, r.year, currentDate, timeRange, null, selectedCustomWeeks, customDateRange)) {
        const uObj = userMap[r.user_id];
        if (isAustralia(uObj)) return;
        const pKey = projMap[r.project_id] || '';
        // Ở tab TOTAL TIME SHEET thì không cộng dồn APEX vào ô TOTAL
        if (viewMode === 'total_timesheet' && pKey === 'APEX') return;

        // Apply filters
        const userName = (uObj?.name || uObj?.full_name || '').toString().trim();
        const userTeam = (uObj?.team || localMaps.userTeamByName?.[userName.toLowerCase()] || '').toString().trim().toUpperCase();

        if (!matchesValueInFilter(userTeam, localFilters.team)) return;
        if (!matchesValueInFilter(pKey, localFilters.project)) return;
        if (!matchesUserInFilter(userName, localFilters.user)) return;

        let rowHours = 0;
        if (timeRange === 'date_range' && customDateRange?.startDate && customDateRange?.endDate) {
          const { totalHours } = filterRecordByDateRange(r, customDateRange.startDate, customDateRange.endDate);
          rowHours = totalHours;
        } else {
          rowHours = (Number(r.mon) || 0) + (Number(r.tue) || 0) + (Number(r.wed) || 0) +
                     (Number(r.thu) || 0) + (Number(r.fri) || 0) + (Number(r.sat) || 0) + (Number(r.sun) || 0);
        }

        if (rowHours > 0) {
          total += rowHours;
          count++;
        }
      }
    });
    return { totalHours: total, count };
  }, [apexTimesheetCache, currentDate, timeRange, selectedCustomWeeks, customDateRange, viewMode, localMaps, localFilters]);

  const loadData = async (force = false) => {
    if (!user) return;
    
    const hasCache = analystTasks && analystTasks.length > 0;
    if (!force && hasCache) {
      // Stale-while-revalidate: fetch silently in the background
    } else {
      setIsLoading(true);
    }
    try {
      // 1. Fetch Vietnam users for mapping, tasks, and timesheet data in parallel
      const [usersList, rawTasks] = await Promise.all([
        fetchUsers(true),
        fetchPersonalSpaceData(user, 50000),
        fetchApexTimesheetData(force)
      ]);

      const uMap = {};
      const tMap = {};
      const userTeamByName = {};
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
        if (u.name && u.team) {
          userTeamByName[u.name.toLowerCase().trim()] = u.team.toUpperCase().trim();
        }
      });
      setLocalMaps({ userMap: uMap, teamMap: tMap, userTeamByName, rawUsers: usersList });

      // 2. Process tasks - Admin gets ALL data
      const processed = processTaskData(rawTasks, uMap, tMap);
      setAnalystTasks(processed);
    } catch (err) {
      console.error('Failed to load personal space data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateReview = async (taskId, newReview) => {
    try {
      setAnalystTasks(prev => (prev || []).map(t => t.id === taskId ? { ...t, reviewTime: newReview, time5Str: newReview } : t));
      await updateApexTaskReview(taskId, newReview);
    } catch (err) {
      console.error('Lỗi khi cập nhật Review time:', err);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  useEffect(() => {
    // Completely disable page-level scrolling so wheeling outside table never scrolls the page
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  // Ensure daily view only uses weekly range
  useEffect(() => {
    if (viewMode === 'daily' && timeRange !== 'week') {
      setTimeRange('week');
    }
  }, [viewMode]);

  const rbacBaseTasks = useMemo(() => {
    const tasks = analystTasks || [];
    if (user?.isAdmin) return tasks;
    
    const uTeam = (user?.team || '').toString().trim().toLowerCase();
    const uName = (user?.name || '').toLowerCase();
    
    return tasks.filter(t => {
      const tTeam = (t.team || '').toString().trim().toLowerCase();
      const isMyTask = (t.createdBy || '').toLowerCase() === uName || 
                       (t.userName || '').toLowerCase() === uName;
      return tTeam === uTeam || isMyTask;
    });
  }, [analystTasks, user]);

  // Dynamic Options for Filters
  const filterOptions = useMemo(() => {
    const data = rbacBaseTasks;
    const selectedTeams = toFilterArray(localFilters.team).map(t => t.toLowerCase());
    const isUUID = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

    // 1. Teams: All distinct valid teams
    const taskTeams = data.map(t => t.team);
    const mapTeams = Object.values(localMaps.teamMap || {});
    const rawUserTeams = (localMaps.rawUsers || []).map(u => u.team);
    const teams = [...new Set([...taskTeams, ...mapTeams, ...rawUserTeams])]
      .filter(t => t && typeof t === 'string' && t.trim() !== '' && t !== 'UNASSIGNED TEAM' && t !== 'null' && !isUUID(t))
      .map(t => t.trim().toUpperCase())
      .filter((v, i, a) => a.indexOf(v) === i)
      .sort();

    // 2. Filter tasks based on selected Team
    const teamTasks = selectedTeams.length > 0
      ? data.filter(t => {
          const tTeam = (t.team || '').toString().trim().toLowerCase();
          const fallbackTeam = (localMaps.userTeamByName?.[(t.userName || '').toLowerCase().trim()] || '').toLowerCase();
          return selectedTeams.includes(tTeam) || selectedTeams.includes(fallbackTeam);
        })
      : data;

    // 3. Projects:
    // Show projects from tasks as well as APEX projects (from dashboardProjects)
    const taskProjects = teamTasks.map(t => t.project);
    const dbProjects = (dashboardProjects || []).map(p => (p.key || p.name || '').trim().toUpperCase());
    const projects = [...new Set([...taskProjects, ...dbProjects])]
      .filter(p => p && p !== 'UNASSIGNED' && p.trim() !== '')
      .map(p => p.trim())
      .filter((v, i, a) => a.indexOf(v) === i)
      .sort();

    if (projects.includes('APEX')) {
      if (!projects.includes('APEX ANNUAL LEAVE')) projects.push('APEX ANNUAL LEAVE');
      if (!projects.includes('APEX FREE')) projects.push('APEX FREE');
      projects.sort();
    }

    // 4. Users:
    // If team is selected: ONLY show users belonging to this team! (Exclude Australia)
    let candidateUsers = [];
    const isAustralia = (u) => {
      const loc = (u?.location || '').toString().toLowerCase();
      return loc.includes('aus') || loc.includes('australia');
    };
    const allKnownUsers = [
      ...(localMaps.rawUsers || []),
      ...(dashboardUsers || [])
    ].filter(u => !isAustralia(u));
    if (selectedTeams.length > 0) {
      const fromUsers = allKnownUsers
        .filter(u => selectedTeams.includes((u.team || '').toString().trim().toLowerCase()))
        .map(u => u.name);

      const fromTasks = teamTasks.map(t => t.userName);

      candidateUsers = [...fromUsers, ...fromTasks];
    } else {
      const fromUsers = allKnownUsers.map(u => u.name);
      const fromTasks = data.map(t => t.userName);
      candidateUsers = [...fromUsers, ...fromTasks];
    }

    const users = [...new Set(candidateUsers.map(u => getCanonicalName(u)))]
      .filter(u => u && typeof u === 'string' && u.trim() !== '' && u !== 'UNKNOWN' && !isUUID(u.trim()) && !u.toUpperCase().includes('JASON'))
      .map(u => u.trim())
      .filter((v, i, a) => a.indexOf(v) === i)
      .sort((a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }));

    return { projects, users, teams };
  }, [rbacBaseTasks, localMaps.teamMap, localMaps.rawUsers, localMaps.userTeamByName, localFilters.team, dashboardProjects, dashboardUsers]);

  // Auto-reset user or project if no longer valid under current team
  useEffect(() => {
    const selUsers = toFilterArray(localFilters.user);
    if (selUsers.length > 0 && filterOptions.users.length > 0) {
      const valid = selUsers.filter(u => filterOptions.users.includes(u));
      if (valid.length !== selUsers.length) setLocalFilters(prev => ({ ...prev, user: valid }));
    }
  }, [filterOptions.users, localFilters.user]);

  useEffect(() => {
    const selProjs = toFilterArray(localFilters.project);
    if (selProjs.length > 0 && filterOptions.projects.length > 0) {
      const valid = selProjs.filter(p => filterOptions.projects.includes(p));
      if (valid.length !== selProjs.length) setLocalFilters(prev => ({ ...prev, project: valid }));
    }
  }, [filterOptions.projects, localFilters.project]);

  const filteredData = useMemo(() => {
    const tasks = rbacBaseTasks;
    if (tasks.length === 0) return [];
    
    const startOfCurrentWeek = startOfWeek(currentDate, { weekStartsOn: 1 });
    const endOfCurrentWeek = endOfWeek(currentDate, { weekStartsOn: 1 });
    const startOfCurrentMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1, 0, 0, 0);
    const endOfCurrentMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0, 23, 59, 59, 999);

    const filtered = tasks.filter(t => {
      // 1. Date Range Filter
      let dateMatch = true;
      if (t.dateObj && viewMode !== 'daily' && viewMode !== 'gantt' && viewMode !== 'timesheet') {
        if (timeRange === 'day') {
          dateMatch = isSameDay(t.dateObj, currentDate);
        } else if (timeRange === 'week') {
          dateMatch = isWithinInterval(t.dateObj, { start: startOfCurrentWeek, end: endOfCurrentWeek });
        } else if (timeRange === 'month') {
          dateMatch = isWithinInterval(t.dateObj, { start: startOfCurrentMonth, end: endOfCurrentMonth });
        } else if (timeRange === 'year') {
          dateMatch = t.dateObj.getFullYear() === currentDate.getFullYear();
        } else if (timeRange === 'custom') {
          const taskWeek = getISOWeek(t.dateObj);
          const taskYear = t.dateObj.getFullYear();
          dateMatch = taskYear === currentDate.getFullYear() && selectedCustomWeeks.includes(taskWeek);
        } else if (timeRange === 'date_range' && customDateRange?.startDate && customDateRange?.endDate) {
          const start = new Date(customDateRange.startDate);
          start.setHours(0, 0, 0, 0);
          const end = new Date(customDateRange.endDate);
          end.setHours(23, 59, 59, 999);
          dateMatch = isWithinInterval(t.dateObj, { start, end });
        }
      }

      if (!dateMatch) return false;

      // 2. Team Filter
      const matchTeam = matchesValueInFilter(t.team, localFilters.team) ||
        matchesValueInFilter(localMaps.userTeamByName?.[(t.userName || '').toLowerCase().trim()], localFilters.team);
      
      // 3. User Filter
      const matchUser = matchesUserInFilter(t.userName, localFilters.user) || matchesUserInFilter(t.user, localFilters.user);
      
      // 4. Project Filter
      const matchProject = matchesValueInFilter(t.project, localFilters.project);
      
      // 5. Search Filter
      const searchTerm = localFilters.search?.trim().toLowerCase();
      const matchSearch = !searchTerm || 
        t.taskName?.toLowerCase().includes(searchTerm) ||
        t.project?.toLowerCase().includes(searchTerm) ||
        t.userName?.toLowerCase().includes(searchTerm);
      
      return matchTeam && matchUser && matchProject && matchSearch;
    });

    // 6. Apply local sort
    const sorted = [...filtered];
    switch (localSort) {
      case 'date-desc': sorted.sort((a, b) => (b.dateObj || 0) - (a.dateObj || 0)); break;
      case 'date-asc': sorted.sort((a, b) => (a.dateObj || 0) - (b.dateObj || 0)); break;
      case 'project-asc': sorted.sort((a, b) => (a.project || '').localeCompare(b.project || '')); break;
      case 'project-desc': sorted.sort((a, b) => (b.project || '').localeCompare(a.project || '')); break;
      case 'user-asc': sorted.sort((a, b) => (a.userName || '').localeCompare(b.userName || '')); break;
      case 'user-desc': sorted.sort((a, b) => (b.userName || '').localeCompare(a.userName || '')); break;
      case 'team-asc': sorted.sort((a, b) => (a.team || '').localeCompare(b.team || '')); break;
      default: break;
    }
    return sorted;
  }, [rbacBaseTasks, localFilters, timeRange, selectedCustomWeeks, customDateRange, localSort, user, currentDate, viewMode]);

  const strictlyFilteredData = useMemo(() => {
    if (user?.isAdmin) return filteredData;
    const uName = (user?.name || '').toLowerCase();
    
    if (user?.isLeader) {
      return filteredData.filter(t => 
        (t.createdBy || '').toLowerCase() === uName ||
        (t.userName || '').toLowerCase() === uName
      );
    }
    return filteredData.filter(t => 
      (t.userName || '').toLowerCase() === uName
    );
  }, [filteredData, user]);

  const { projectGroups, teamGroups, ganttTimeline, workloadData, weeklyData, timesheetData, projectTimesheetData, deepAnalysisData, efficiencyData } = usePersonalSpaceEngine({ filteredData, strictlyFilteredData, analystTasks, filterOptions, weekOffset, timeRange, selectedTimeMetric, manualData });

  const toggleWeek = (key) => {
    setExpandedWeeks(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const scopeLabel = useMemo(() => {
    if (user?.isAdmin) return { label: 'Global Intelligence', sub: 'Admin Oversight Mode', color: 'text-rose-500', bg: 'bg-rose-500/10' };
    if (user?.team) return { label: 'Team Intelligence', sub: `${user.team} Collaboration Mode`, color: 'text-amber-500', bg: 'bg-amber-500/10' };
    return { label: 'Personal Intelligence', sub: 'Individual Performance Mode', color: 'text-emerald-500', bg: 'bg-emerald-500/10' };
  }, [user]);

  const exportListView = () => {
    try {
      const wb = XLSX.utils.book_new();
      const rows = [
        ['APEX SOUTHERN CROSS ENGINEERING - TASKS LIST'],
        [`Generated: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`],
        [],
        [
          'No.',
          'Project',
          'Task Name',
          'Assigned To',
          'Team',
          'Status',
          'Planned Start',
          'Planned End',
          'Hours Planned',
          'Hours Complete'
        ]
      ];

      (strictlyFilteredData || []).forEach((t, idx) => {
        rows.push([
          idx + 1,
          t.project || t.projectName || '',
          t.task || t.name || t.detail || '',
          t.assignedTo || t.user || '',
          t.team || '',
          t.status || '',
          t.plannedStart || t.planned_start || '',
          t.plannedEnd || t.planned_end || '',
          t.hoursPlanned !== undefined ? Number(t.hoursPlanned) : (t.hours_planned !== undefined ? Number(t.hours_planned) : 0),
          t.hoursComplete !== undefined ? Number(t.hoursComplete) : (t.hours_complete !== undefined ? Number(t.hours_complete) : 0)
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = [
        { wch: 8 },
        { wch: 25 },
        { wch: 40 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 18 },
        { wch: 18 },
        { wch: 16 },
        { wch: 16 }
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Tasks List');
      XLSX.writeFile(wb, `APEX_Tasks_List_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`);
    } catch (err) {
      console.error('Error exporting list view to Excel:', err);
    }
  };

  const exportDailyTimesheet = () => {
    try {
      const wb = XLSX.utils.book_new();
      const dates = timesheetData?.weekDates || [];
      const rows = [
        ['APEX SOUTHERN CROSS ENGINEERING - DAILY TIMESHEET'],
        [`Week: W${getISOWeek(currentDate)} (${dates[0] ? format(dates[0], 'dd/MM/yyyy') : ''} - ${dates[6] ? format(dates[6], 'dd/MM/yyyy') : ''}) | Year: ${currentDate.getFullYear()}`],
        [],
        [
          'No.',
          'Team',
          'Project',
          'Task Name',
          'User',
          dates[0] ? `Mon (${format(dates[0], 'dd/MM')})` : 'Mon',
          dates[1] ? `Tue (${format(dates[1], 'dd/MM')})` : 'Tue',
          dates[2] ? `Wed (${format(dates[2], 'dd/MM')})` : 'Wed',
          dates[3] ? `Thu (${format(dates[3], 'dd/MM')})` : 'Thu',
          dates[4] ? `Fri (${format(dates[4], 'dd/MM')})` : 'Fri',
          dates[5] ? `Sat (${format(dates[5], 'dd/MM')})` : 'Sat',
          dates[6] ? `Sun (${format(dates[6], 'dd/MM')})` : 'Sun',
          'Total Hours'
        ]
      ];

      let rowIdx = 1;
      (timesheetData?.teams || []).forEach(team => {
        (team.projects || []).forEach(proj => {
          (proj.tasks || []).forEach(task => {
            const d = task.daily || [0, 0, 0, 0, 0, 0, 0];
            rows.push([
              rowIdx++,
              team.name || task.team || '',
              proj.name || task.project || '',
              task.name || '',
              task.user || '',
              d[0] > 0 ? Number(d[0].toFixed(2)) : '',
              d[1] > 0 ? Number(d[1].toFixed(2)) : '',
              d[2] > 0 ? Number(d[2].toFixed(2)) : '',
              d[3] > 0 ? Number(d[3].toFixed(2)) : '',
              d[4] > 0 ? Number(d[4].toFixed(2)) : '',
              d[5] > 0 ? Number(d[5].toFixed(2)) : '',
              d[6] > 0 ? Number(d[6].toFixed(2)) : '',
              task.totalHours > 0 ? Number(task.totalHours.toFixed(2)) : (task.total > 0 ? Number(task.total.toFixed(2)) : 0)
            ]);
          });
        });
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = [
        { wch: 8 },
        { wch: 16 },
        { wch: 25 },
        { wch: 35 },
        { wch: 22 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 16 }
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Daily Timesheet');
      XLSX.writeFile(wb, `APEX_Daily_Timesheet_W${getISOWeek(currentDate)}_${currentDate.getFullYear()}.xlsx`);
    } catch (err) {
      console.error('Error exporting daily timesheet to Excel:', err);
    }
  };

  const exportGantt = () => {
    try {
      const wb = XLSX.utils.book_new();
      const rows = [
        ['APEX SOUTHERN CROSS ENGINEERING - GANTT TIMELINE & PROJECT SCHEDULE'],
        [`Generated: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`],
        [],
        [
          'No.',
          'Project Code',
          'Project Name',
          'Task / Work Package',
          'Assigned To',
          'Planned Start',
          'Planned End',
          'Progress (%)',
          'Status'
        ]
      ];

      let rowIdx = 1;
      (projectGroups || []).forEach(group => {
        (group.tasks || []).forEach(task => {
          rows.push([
            rowIdx++,
            group.key || group.projectCode || '',
            group.name || group.projectName || group.key || '',
            task.name || task.task || task.detail || '',
            task.assignedTo || task.user || '',
            task.plannedStart || task.planned_start || '',
            task.plannedEnd || task.planned_end || '',
            task.progress !== undefined ? `${task.progress}%` : '',
            task.status || ''
          ]);
        });
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = [
        { wch: 8 },
        { wch: 20 },
        { wch: 35 },
        { wch: 40 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 }
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Gantt Schedule');
      XLSX.writeFile(wb, `APEX_Gantt_Schedule_${format(new Date(), 'yyyyMMdd')}.xlsx`);
    } catch (err) {
      console.error('Error exporting Gantt to Excel:', err);
    }
  };

  const handleExportAll = () => {
    switch (viewMode) {
      case 'total_timesheet':
        totalTimesheetRef.current?.exportExcel?.();
        break;
      case 'project':
        projectViewRef.current?.exportExcel ? projectViewRef.current.exportExcel() : projectViewRef.current?.exportCSV?.();
        break;
      case 'timesheet':
        apexTimesheetRef.current?.exportExcel?.();
        break;
      case 'timesheet_plus':
        timesheetPlusRef.current?.exportExcel?.();
        break;
      case 'performance':
        performanceRef.current?.exportExcel ? performanceRef.current.exportExcel() : performanceRef.current?.exportCSV?.();
        break;
      case 'performance_timesheet':
        performanceTimesheetRef.current?.exportExcel ? performanceTimesheetRef.current.exportExcel() : performanceTimesheetRef.current?.exportCSV?.();
        break;
      case 'daily':
        exportDailyTimesheet();
        break;
      case 'list':
        exportListView();
        break;
      case 'gantt':
        exportGantt();
        break;
      default:
        exportListView();
        break;
    }
  };

  if (isLoading && (!analystTasks || analystTasks.length === 0)) {
    return (
      <div className="space-y-[10px] pb-20">
        <div className="h-[50vh] flex flex-col items-center justify-center space-y-4">
          <div className="w-12 h-12 border-4 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-400">Syncing Intelligence...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="tab-personal w-full h-full flex flex-col gap-[6px] animate-in fade-in duration-700 overflow-hidden">
      {/* Sticky Header + Filter Wrapper */}
      <div className="shrink-0 z-[40] w-full flex flex-col gap-[6px] pb-1 pt-0" style={{ background: 'var(--bg-main, #0f172a)' }}>
      {/* Header */}
      <div className="personal-header-card">

        {/* Windows 11 Fluent Toolbar - REDESIGNED */}
        <div className="flex items-center gap-[12px] overflow-x-auto custom-scrollbar py-[4px] flex-nowrap">
          
          <NeumorphicPersonalSwitcher viewMode={viewMode} setViewMode={setViewMode} />

          {/* Search Input in Top Toolbar (Stretched) */}
          <div className="flex-1 min-w-[200px] px-2">
            <NeumorphicSearch 
              value={localFilters.search} 
              onChange={(e) => setLocalFilters(prev => ({ ...prev, search: e.target.value }))} 
              placeholder="Search ..." 
            />
          </div>

          <div className="flex items-center justify-center shrink-0 w-[46px] h-[46px] group cursor-pointer transition-all duration-300 hover:scale-110">
            <Filter size={24} className="text-[#4f46e5] fill-[#4f46e5] drop-shadow-[0_0_8px_rgba(79,70,229,0.4)]" />
          </div>

          {user?.isAdmin && (
            <NeumorphicMultiDropdown
              values={localFilters.team}
              onChange={vals => {
                setLocalFilters(prev => ({
                  ...prev,
                  team: vals,
                  user: [],
                  project: []
                }));
              }}
              options={filterOptions.teams}
              defaultLabel="TEAMS"
              allLabel="ALL TEAMS"
              className="min-w-[140px] shrink-0"
            />
          )}

          <NeumorphicMultiDropdown
            values={localFilters.project}
            onChange={vals => setLocalFilters(prev => ({ ...prev, project: vals }))}
            options={filterOptions.projects}
            defaultLabel="PROJECTS"
            allLabel="ALL PROJECTS"
            className="min-w-[140px] shrink-0"
          />

          <NeumorphicMultiDropdown
            values={localFilters.user}
            onChange={vals => setLocalFilters(prev => ({ ...prev, user: vals }))}
            options={filterOptions.users}
            defaultLabel="MEMBERS"
            allLabel="ALL MEMBERS"
            className="min-w-[140px] shrink-0"
          />

          <button 
            onClick={() => setLocalFilters({ team: [], user: [], project: [], search: '' })}
            className={`w-[60px] h-[46px] flex items-center justify-center text-[14px] font-bold rounded-xl transition-all shrink-0 border ${isDark ? 'bg-slate-800 text-indigo-400 hover:bg-slate-700 border-slate-700 shadow-[4px_4px_10px_#0f172a,-4px_-4px_10px_#334155] active:shadow-[inset_3px_3px_8px_#0f172a,inset_-3px_-3px_8px_#334155]' : 'bg-white text-[#4f46e5] hover:bg-slate-50 border-white/50 shadow-[4px_4px_10px_rgba(163,177,198,0.4),-4px_-4px_10px_rgba(255,255,255,1)] active:shadow-[inset_3px_3px_8px_rgba(163,177,198,0.4),inset_-3px_-3px_8px_rgba(255,255,255,1)]'}`}
          >
            Clear
          </button>

          {/* Sort Dropdown */}
          {viewMode !== 'neural-brain' && (
            <div className="flex items-center shrink-0 border-l border-r border-[var(--border)] px-3 mx-1">
              <NeumorphicDropdown
                icon={ArrowUpDown}
                value={localSort}
                onChange={e => setLocalSort(e.target.value)}
                options={[
                  { value: 'date-desc', label: 'Date ↓ Newest' },
                  { value: 'date-asc', label: 'Date ↑ Oldest' },
                  { value: 'project-asc', label: 'Project A→Z' },
                  { value: 'project-desc', label: 'Project Z→A' },
                  { value: 'user-asc', label: 'User A→Z' },
                  { value: 'user-desc', label: 'User Z→A' },
                  { value: 'team-asc', label: 'Team A→Z' }
                ]}
                defaultLabel="Sort By..."
                className="min-w-[170px]"
              />
            </div>
          )}

            {/* Time Segmented Control (New Design) */}
            {['list', 'daily', 'project', 'timesheet', 'timesheet_plus', 'total_timesheet', 'performance_timesheet', 'gantt', 'performance', 'network'].includes(viewMode) && (
              <div className={`flex items-center gap-1 p-[3px] backdrop-blur-md rounded-xl shadow-inner relative shrink-0 ${
                isDark 
                  ? 'bg-slate-950/80 border border-slate-800' 
                  : 'bg-slate-200/50 border border-white/20'
              }`}>
                {['week', 'month', 'year', 'custom', 'date_range'].map((id) => {
                  const isActive = timeRange === id;
                  return (
                    <button
                      key={id}
                      onClick={() => setTimeRange(id)}
                      className={`relative w-[46px] h-[46px] text-[14px] font-black uppercase transition-all duration-300 z-10 time-range-btn flex items-center justify-center ${
                        isActive ? 'active' : ''
                      }`}
                      title={
                        id === 'custom' 
                          ? 'W+ : Custom Weeks (Chọn tuần tùy ý)' 
                          : id === 'date_range' 
                          ? 'D+ : Date Range (Xem theo khoảng ngày tùy chọn)' 
                          : undefined
                      }
                    >
                      {{ week: 'W', month: 'M', year: 'Y', custom: 'W+', date_range: 'D+' }[id]}
                      {isActive && (
                        <motion.div
                          layoutId="activeRange"
                          className="absolute inset-0 rounded-lg z-[-1] toolbar-active-bg"
                          transition={{ type: "spring", bounce: 0.25, duration: 0.5 }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

          {/* Action Group: Sync */}
          <div className={`flex items-center p-[3px] backdrop-blur-md rounded-xl shadow-inner shrink-0 ml-auto ${
            isDark 
              ? 'bg-slate-950/80 border border-slate-800' 
              : 'bg-slate-200/50 border border-white/20'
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


      </div>{/* End Sticky Wrapper */}

      {/* Content Area */}
      {/* Timesheet Summary & Navigation Header (Visible for Daily, Project, and Gantt) */}
      <div className="px-[10px] flex-1 min-h-0 flex flex-col gap-[6px] overflow-hidden">
      {/* --- CONTENT AREA: STATS & TIME NAVIGATION --- */}
      <div className="personal-stats-bar relative z-[38] shrink-0">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between stats-summary-bar gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] shadow-sm">
              <span className="text-[14px] font-black text-[var(--text-muted)] uppercase tracking-widest">Total Hours:</span>
              <span className="text-[14px] font-black stat-val-hours">
                {['timesheet', 'timesheet_plus', 'total_timesheet', 'performance_timesheet'].includes(viewMode)
                  ? (timesheetWeeklyStats.totalHours || 0).toFixed(1)
                  : ((viewMode === 'daily' || viewMode === 'list') ? timesheetData?.grandTotalHours : projectTimesheetData?.grandTotalHours || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] shadow-sm">
              <span className="text-[14px] font-black text-[var(--text-muted)] uppercase tracking-widest">Tasks:</span>
              <span className="text-[14px] font-black stat-val-tasks">
                {['timesheet', 'timesheet_plus', 'total_timesheet', 'performance_timesheet'].includes(viewMode)
                  ? timesheetWeeklyStats.count
                  : ((viewMode === 'daily' || viewMode === 'list') ? timesheetData?.grandTotalTasks : projectTimesheetData?.grandTotalTasks || 0)}
              </span>
            </div>


              <div className="w-[1px] h-8 bg-[var(--border)] mx-2 hidden xl:block" />

              {/* Drop List for Time Metric (Available for Daily, Project, and Timesheet views) */}
              {['daily', 'project', 'timesheet'].includes(viewMode) && (() => {
                const currentMetric = TIME_METRICS.find(m => m.value === selectedTimeMetric) || TIME_METRICS[0];
                return (
                  <div className="relative inline-flex items-center group">
                    <select
                      value={selectedTimeMetric}
                      onChange={(e) => setSelectedTimeMetric(e.target.value)}
                      className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                      title="Select Time Metric"
                    >
                      {TIME_METRICS.map(m => (
                        <option key={m.value} value={m.value} className="bg-[var(--bg-card)] text-[var(--text-main)] py-1 font-bold">
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border ${currentMetric.bg} ${currentMetric.color} text-[13px] font-black tracking-wider uppercase shadow-sm transition-all duration-300 group-hover:scale-[1.02] cursor-pointer`}>
                      <span className={`w-2 h-2 rounded-full ${currentMetric.dot} animate-pulse`} />
                      <span>{currentMetric.label}</span>
                      <ChevronDown size={14} className="opacity-70 ml-0.5 transition-transform duration-200 group-hover:translate-y-0.5" />
                    </div>
                  </div>
                );
              })()}

              {/* Export Excel Button (Always available for ALL tabs) */}
              <button
                onClick={handleExportAll}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-black rounded-xl shadow-sm transition-all duration-200 hover:scale-[1.02] cursor-pointer"
                title={`Export current tab (${viewMode.toUpperCase()}) to Excel (.xlsx)`}
              >
                <Download size={14} />
                <span>EXPORT EXCEL</span>
              </button>
            </div>

            {/* Enhanced Year/Week/Month/Custom Picker + Navigation */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 p-1.5 rounded-xl shadow-sm date-picker-wrapper">
                {timeRange === 'date_range' ? (
                  <div className="flex items-center gap-2 px-1">
                    <div className="flex items-center gap-1.5 text-indigo-500 dark:text-indigo-400">
                      <Calendar size={15} className="shrink-0" />
                      <span className="text-[12px] font-black uppercase tracking-wider">Từ:</span>
                    </div>
                    <input 
                      type="date"
                      value={customDateRange.startDate}
                      onChange={(e) => setCustomDateRange(prev => ({ ...prev, startDate: e.target.value }))}
                      className="bg-[var(--bg-surface)] rounded-lg h-[32px] px-2 text-[13px] font-black outline-none border border-slate-300 dark:border-slate-700 text-[var(--text-main)] cursor-pointer"
                    />
                    <span className="text-[14px] font-black text-slate-400">→</span>
                    <div className="flex items-center gap-1.5 text-indigo-500 dark:text-indigo-400">
                      <span className="text-[12px] font-black uppercase tracking-wider">Đến:</span>
                    </div>
                    <input 
                      type="date"
                      value={customDateRange.endDate}
                      onChange={(e) => setCustomDateRange(prev => ({ ...prev, endDate: e.target.value }))}
                      className="bg-[var(--bg-surface)] rounded-lg h-[32px] px-2 text-[13px] font-black outline-none border border-slate-300 dark:border-slate-700 text-[var(--text-main)] cursor-pointer"
                    />
                  </div>
                ) : (
                  <>
                    <select 
                      className="bg-[var(--bg-surface)] rounded-lg h-[32px] px-2 text-[14px] font-black outline-none cursor-pointer transition-all border date-picker-year"
                      value={currentDate.getFullYear()}
                      onChange={(e) => {
                        const targetYear = parseInt(e.target.value);
                        const newDate = new Date(currentDate);
                        newDate.setFullYear(targetYear);
                        setCurrentDate(newDate);
                      }}
                    >
                      {[2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                    
                    {timeRange === 'custom' ? (
                      <>
                        <div className="w-[1px] h-4 bg-indigo-500/20" />
                        <MultiWeekPicker 
                          selectedWeeks={selectedCustomWeeks}
                          onChange={setSelectedCustomWeeks}
                          year={currentDate.getFullYear()}
                          isDark={isDark}
                        />
                      </>
                    ) : timeRange !== 'year' && (
                      <>
                        <div className="w-[1px] h-4 bg-indigo-500/20" />
                        
                        <div className="flex items-center gap-1.5 px-1">
                          <span className="text-[14px] font-black text-indigo-500/60">
                            {timeRange === 'week' ? 'W' : 'M'}
                          </span>
                          {timeRange === 'week' ? (
                            <select 
                              className="bg-[var(--bg-surface)] rounded-lg h-[32px] px-2 text-[14px] font-black outline-none cursor-pointer transition-all border date-picker-sub"
                              value={getISOWeek(currentDate)}
                              onChange={(e) => {
                                const targetWeek = parseInt(e.target.value);
                                const currentWeek = getISOWeek(currentDate);
                                setCurrentDate(addDays(currentDate, (targetWeek - currentWeek) * 7));
                              }}
                            >
                              {[...Array(53)].map((_, i) => <option key={i+1} value={i+1}>{i+1}</option>)}
                            </select>
                          ) : (
                            <select 
                              className="bg-[var(--bg-surface)] rounded-lg h-[32px] px-2 text-[14px] font-black outline-none cursor-pointer transition-all border date-picker-sub"
                              value={currentDate.getMonth() + 1}
                              onChange={(e) => {
                                const targetMonth = parseInt(e.target.value) - 1;
                                const newDate = new Date(currentDate);
                                newDate.setMonth(targetMonth);
                                setCurrentDate(newDate);
                              }}
                            >
                              {[...Array(12)].map((_, i) => <option key={i+1} value={i+1}>{i+1}</option>)}
                            </select>
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>

              {timeRange !== 'custom' && timeRange !== 'date_range' && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      if (timeRange === 'week') {
                        setCurrentDate(addDays(currentDate, -7));
                      } else if (timeRange === 'month') {
                        const newDate = new Date(currentDate);
                        newDate.setMonth(currentDate.getMonth() - 1);
                        setCurrentDate(newDate);
                      } else if (timeRange === 'year') {
                        const newDate = new Date(currentDate);
                        newDate.setFullYear(currentDate.getFullYear() - 1);
                        setCurrentDate(newDate);
                      } else {
                        setCurrentDate(addDays(currentDate, -1));
                      }
                    }}
                    className="w-[32px] h-[32px] rounded-lg flex items-center justify-center transition-all date-nav-btn"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={() => {
                      if (timeRange === 'week') {
                        setCurrentDate(addDays(currentDate, 7));
                      } else if (timeRange === 'month') {
                        const newDate = new Date(currentDate);
                        newDate.setMonth(currentDate.getMonth() + 1);
                        setCurrentDate(newDate);
                      } else if (timeRange === 'year') {
                        const newDate = new Date(currentDate);
                        newDate.setFullYear(currentDate.getFullYear() + 1);
                        setCurrentDate(newDate);
                      } else {
                        setCurrentDate(addDays(currentDate, 1));
                      }
                    }}
                    className="w-[32px] h-[32px] rounded-lg flex items-center justify-center transition-all date-nav-btn"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}

              {weekOffset !== 0 && timeRange !== 'custom' && timeRange !== 'date_range' && (
                <button
                  onClick={() => setCurrentDate(new Date())}
                  className="text-[10px] font-bold uppercase tracking-wider px-3 py-1.5 rounded transition-all date-today-btn"
                >
                  {timeRange === 'week' ? 'Current Week' : timeRange === 'month' ? 'Current Month' : timeRange === 'year' ? 'Current Year' : 'Today'}
                </button>
              )}
            </div>
          </div>
        </div>

      {viewMode === 'list' && (
        <div className="personal-table-wrapper">
          <div className="max-h-[calc(100vh-335px)] overflow-auto custom-scrollbar sticky-header-container">
            <UnifiedTable 
              data={strictlyFilteredData}
              columnFilters={columnFilters}
              setColumnFilters={setColumnFilters}
              sortConfig={sortConfig}
              handleSort={handleSort}
              columnOptions={filterOptions}
              stickyOffset="0px"
              onUpdateReview={handleUpdateReview}
            />
          </div>
        </div>
      )}

      {viewMode === 'project' && (
        <ProjectView 
          ref={projectViewRef}
          filteredData={filteredData}
          analystTasks={analystTasks}
          dashboardProjects={dashboardProjects}
          getProjectColor={getProjectColor}
          selectedTimeMetric={selectedTimeMetric}
          timeRange={timeRange}
          customDateRange={customDateRange}
          currentDate={currentDate}
          searchQuery={localFilters.search || ''}
        />
      )}

      {viewMode === 'network' && (
        <div className="flex-1 min-h-0 h-[calc(100vh-250px)] overflow-hidden" style={{ padding: '10px' }}>
          <ProjectTaskNetwork
            tasks={filteredData || []}
            allTasks={analystTasks || []}
            dashboardProjects={dashboardProjects}
            dashboardUsers={dashboardUsers}
            getProjectColor={getProjectColor}
            theme={theme}
          />
        </div>
      )}

      {viewMode === 'gantt' && (
        <GanttView 
          projectGroups={projectGroups} 
          ganttTimeline={ganttTimeline} 
          selectedTimeMetric={selectedTimeMetric} 
          timeRange={timeRange} 
          expandedProjects={expandedProjects} 
          setExpandedProjects={setExpandedProjects} 
          getProjectColor={getProjectColor} 
          workloadData={workloadData} 
        />
      )}




      {viewMode === 'daily' && (
        <TimesheetView timesheetData={timesheetData} getProjectColor={getProjectColor} onExportExcel={exportDailyTimesheet} />
      )}

      {viewMode === 'timesheet' && (
        <ApexTimesheetView 
          ref={apexTimesheetRef}
          currentDate={currentDate}
          timeRange={timeRange}
          selectedWeeks={selectedCustomWeeks}
          customDateRange={customDateRange}
          getProjectColor={getProjectColor}
          selectedTimeMetric={selectedTimeMetric}
          rawUsers={localMaps.rawUsers}
          userTeamByName={localMaps.userTeamByName}
          dashboardProjects={dashboardProjects}
          dashboardUsers={dashboardUsers}
          selectedTeam={localFilters.team}
          selectedProject={localFilters.project}
          selectedUser={localFilters.user}
          searchQuery={localFilters.search || ''}
        />
      )}

      {viewMode === 'timesheet_plus' && (
        <TimesheetPlusView 
          ref={timesheetPlusRef}
          currentDate={currentDate}
          timeRange={timeRange}
          selectedWeeks={selectedCustomWeeks}
          customDateRange={customDateRange}
          getProjectColor={getProjectColor}
          selectedTimeMetric={selectedTimeMetric}
          rawUsers={localMaps.rawUsers}
          userTeamByName={localMaps.userTeamByName}
          dashboardProjects={dashboardProjects}
          dashboardUsers={dashboardUsers}
          selectedTeam={localFilters.team}
          selectedProject={localFilters.project}
          selectedUser={localFilters.user}
          searchQuery={localFilters.search || ''}
        />
      )}

      {viewMode === 'total_timesheet' && (
        <TotalTimesheetView 
          ref={totalTimesheetRef}
          currentDate={currentDate}
          timeRange={timeRange}
          selectedWeeks={selectedCustomWeeks}
          customDateRange={customDateRange}
          getProjectColor={getProjectColor}
          selectedTimeMetric={selectedTimeMetric}
          rawUsers={localMaps.rawUsers}
          userTeamByName={localMaps.userTeamByName}
          dashboardProjects={dashboardProjects}
          dashboardUsers={dashboardUsers}
          selectedTeam={localFilters.team}
          selectedProject={localFilters.project}
          selectedUser={localFilters.user}
          searchQuery={localFilters.search || ''}
        />
      )}

      {viewMode === 'performance' && (
        <div className="flex-1 min-h-0 h-full overflow-hidden">
          <PerformanceView 
            ref={performanceRef}
            filteredData={filteredData}
            dashboardProjects={dashboardProjects}
            dashboardUsers={dashboardUsers}
            dashboardLeave={dashboardLeave}
            getProjectColor={getProjectColor}
            selectedTimeMetric={selectedTimeMetric}
            currentDate={currentDate}
            timeRange={timeRange}
            customDateRange={customDateRange}
            selectedTeam={localFilters.team}
            rawUsers={localMaps.rawUsers}
            userTeamByName={localMaps.userTeamByName}
          />
        </div>
      )}

      {viewMode === 'performance_timesheet' && (
        <div className="flex-1 min-h-0 h-full overflow-hidden">
          <PerformanceTimesheetView 
            ref={performanceTimesheetRef}
            filteredData={filteredData}
            analystTasks={analystTasks}
            dashboardProjects={dashboardProjects}
            dashboardUsers={dashboardUsers}
            dashboardLeave={dashboardLeave}
            getProjectColor={getProjectColor}
            selectedTimeMetric={selectedTimeMetric}
            currentDate={currentDate}
            timeRange={timeRange}
            selectedWeeks={selectedCustomWeeks}
            customDateRange={customDateRange}
            selectedTeam={localFilters.team}
            selectedProject={localFilters.project}
            selectedUser={localFilters.user}
            searchQuery={localFilters.search || ''}
            rawUsers={localMaps.rawUsers}
            userTeamByName={localMaps.userTeamByName}
          />
        </div>
      )}

      </div>
    </div>
  );
};

export default PersonalSpace; // updated
