import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import { useApp } from '../../context/AppContext';

const NeumorphicMultiDropdown = ({
  values = [],
  onChange,
  options = [],
  defaultLabel = 'SELECT',
  allLabel,
  icon: Icon,
  className = '',
  disabled = false
}) => {
  const { theme } = useApp();
  const isDark = theme === 'DARK' || theme === 'GALAXY';

  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 200 });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const selectedValues = Array.isArray(values)
    ? values
    : values
    ? [values]
    : [];

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target) &&
        menuRef.current &&
        !menuRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setMenuPos({
        top: rect.bottom + 6,
        left: rect.left,
        width: Math.max(200, rect.width)
      });
    }
    setOpen(prev => !prev);
  };

  const toggleValue = (val) => {
    if (!onChange) return;
    const exists = selectedValues.includes(val);
    const next = exists
      ? selectedValues.filter(v => v !== val)
      : [...selectedValues, val];
    onChange(next);
  };

  const getOptionObj = (opt) =>
    typeof opt === 'object' ? opt : { value: opt, label: opt };

  let displayLabel = defaultLabel;
  if (selectedValues.length === 1) {
    const found = options.map(getOptionObj).find(o => o.value === selectedValues[0]);
    displayLabel = found ? found.label : selectedValues[0];
  } else if (selectedValues.length > 1) {
    displayLabel = `${selectedValues.length} ${defaultLabel}`;
  }

  return (
    <div
      ref={triggerRef}
      className={`relative inline-flex items-center group ${className} ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      }`}
    >
      <button
        type="button"
        onClick={toggleOpen}
        disabled={disabled}
        title={selectedValues.length > 0 ? selectedValues.join(', ') : defaultLabel}
        className={`neumorphic-dropdown-wrapper w-full text-left ${
          disabled ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="flex items-center overflow-hidden ml-3 mr-2">
          {Icon && <Icon size={14} className="text-[var(--text-muted)] mr-2 shrink-0" />}
          <span className="text-[14px] font-semibold text-[var(--text-main)] truncate">
            {displayLabel}
          </span>
        </div>

        <div className="neumorphic-dropdown-icon">
          <ChevronDown
            size={16}
            strokeWidth={2.5}
            className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.width}px`,
              padding: '10px',
              borderRadius: '5px'
            }}
            className={`z-[9999] border shadow-2xl max-h-[300px] overflow-y-auto custom-scrollbar backdrop-blur-md ${
              isDark
                ? 'bg-slate-900/95 border-slate-700 text-slate-100'
                : 'bg-white/95 border-slate-200 text-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={() => onChange && onChange([])}
              style={{ padding: '6px 10px', borderRadius: '5px' }}
              className={`w-full flex items-center justify-between text-[13px] font-bold transition-colors ${
                selectedValues.length === 0
                  ? 'text-indigo-500 bg-indigo-500/10'
                  : 'hover:bg-indigo-500/5 text-[var(--text-muted)]'
              }`}
            >
              <span>{allLabel || `ALL ${defaultLabel}`}</span>
              {selectedValues.length === 0 && <Check size={14} className="text-indigo-500" />}
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            {options.map((rawOpt) => {
              const opt = getOptionObj(rawOpt);
              const checked = selectedValues.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggleValue(opt.value)}
                  style={{ padding: '6px 10px', borderRadius: '5px' }}
                  className={`w-full flex items-center gap-2.5 text-[13px] font-semibold transition-colors text-left ${
                    checked
                      ? 'bg-indigo-500/10 text-indigo-500 dark:text-indigo-300'
                      : 'hover:bg-indigo-500/5'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                      checked
                        ? 'bg-indigo-500 border-indigo-500 text-white'
                        : 'border-slate-400 dark:border-slate-600'
                    }`}
                  >
                    {checked && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

export default NeumorphicMultiDropdown;
