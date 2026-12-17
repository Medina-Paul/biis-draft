"use client";

import React from "react";

interface AnalyticsCardProps {
  category?: string;
  title: string;
  subtitle?: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared card shell for analytics cards on the Overview page.
 */
export function AnalyticsCard({
  category,
  title,
  subtitle,
  meta,
  children,
}: AnalyticsCardProps) {
  return (
    <section className="bg-white border border-brand-rule rounded-lg p-6 flex flex-col h-full min-w-0">
      <header className="pb-4 border-b border-brand-rule shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {category && (
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted leading-none mb-1.5">
                {category}
              </span>
            )}
            <h2 className="font-display text-[17px] leading-snug font-semibold text-brand-navy">
              {title}
            </h2>
          </div>
          {meta !== undefined && meta !== null && (
            <span className="shrink-0 text-xs font-medium text-brand-muted tabular-nums mt-0.5">
              {meta}
            </span>
          )}
        </div>
        {subtitle && (
          <p
            className="text-xs text-brand-muted mt-1 leading-relaxed truncate"
            title={subtitle}
          >
            {subtitle}
          </p>
        )}
      </header>

      <div className="pt-5 flex-1 flex flex-col min-w-0">{children}</div>
    </section>
  );
}

export interface VerticalBarItem {
  id: string;
  label: string;
  subLabel?: string;
  value: number;
  tooltip: string;
  highlighted?: boolean;
  selected?: boolean;
}

interface VerticalBarChartProps {
  items: VerticalBarItem[];
  ariaLabel: string;
  onSelect?: (id: string) => void;
  emptyMessage?: string;
}

/**
 * Shared vertical bar chart used by both Timeline (Monthly Blotter Volume)
 * and Pattern (Incidents by Time of Day) for identical visual weight and axes.
 */
export function VerticalBarChart({
  items,
  ariaLabel,
  onSelect,
  emptyMessage = "No data in selected period.",
}: VerticalBarChartProps) {
  if (items.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-brand-muted border border-dashed border-brand-rule rounded-md">
        {emptyMessage}
      </div>
    );
  }

  const maxVal = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="w-full" role="img" aria-label={ariaLabel}>
      {/* Chart Plot Area with Subtle Horizontal Grid Lines */}
      <div className="relative h-44 pt-5 pb-1">
        {/* Background grid lines */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-5 bottom-1 flex flex-col justify-between pointer-events-none"
        >
          <div className="border-t border-brand-rule/50" />
          <div className="border-t border-brand-rule/50" />
          <div className="border-t border-brand-rule/50" />
          <div className="border-t border-brand-rule" />
        </div>

        {/* Bars in one single horizontal row */}
        <div
          className="relative z-10 grid gap-2 h-full items-end px-1"
          style={{
            gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
          }}
        >
          {items.map((item) => {
            const pct =
              item.value === 0
                ? 3
                : Math.max(10, Math.round((item.value / maxVal) * 100));
            const barColor = item.selected
              ? "bg-brand-royal ring-2 ring-brand-royal/30"
              : item.highlighted
              ? "bg-brand-navy"
              : "bg-brand-royal/75 group-hover:bg-brand-royal";

            const content = (
              <div className="flex flex-col items-center justify-end h-full w-full">
                <span className="text-[11px] font-semibold text-brand-navy tabular-nums mb-1 leading-none">
                  {item.value}
                </span>
                <div className="w-full flex-1 flex items-end justify-center min-h-0">
                  <div
                    className={`w-full max-w-[34px] rounded-t-md transition-colors ${barColor}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              </div>
            );

            if (onSelect) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  title={item.tooltip}
                  className="h-full w-full group focus:outline-none cursor-pointer"
                >
                  {content}
                </button>
              );
            }

            return (
              <div key={item.id} title={item.tooltip} className="h-full w-full group">
                {content}
              </div>
            );
          })}
        </div>
      </div>

      {/* X-Axis Labels (Always Single Row) */}
      <div
        className="grid gap-1 mt-2 px-0.5"
        style={{
          gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        }}
      >
        {items.map((item) => {
          const labelInner = (
            <>
              <span
                className={`block text-[10px] tabular-nums whitespace-nowrap ${
                  item.selected || item.highlighted
                    ? "font-semibold text-brand-navy"
                    : "text-brand-muted"
                }`}
              >
                {item.label}
              </span>
              {item.subLabel && (
                <span className="block text-[9.5px] text-brand-muted/85 tabular-nums whitespace-nowrap">
                  {item.subLabel}
                </span>
              )}
            </>
          );

          if (onSelect) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                title={item.tooltip}
                className="text-center leading-tight min-w-0 cursor-pointer hover:text-brand-royal focus:outline-none"
              >
                {labelInner}
              </button>
            );
          }

          return (
            <div
              key={item.id}
              title={item.tooltip}
              className="text-center leading-tight min-w-0"
            >
              {labelInner}
            </div>
          );
        })}
      </div>
    </div>
  );
}
