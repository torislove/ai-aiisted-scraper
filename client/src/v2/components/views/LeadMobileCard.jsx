import React, { memo } from 'react';
import { CheckCircle2, Copy, ExternalLink, MapPin, MessageSquare, Phone, Smartphone, Star } from 'lucide-react';
import { cx } from '../../uiFormatters';
import { VendorAvatar } from '../cards/MetricCard';
import { calculateHaversineKm, countSocialProfiles } from '../../utils/leadHelpers';
import { leadSourceMeta } from '../../utils/leadSource';
import { getAllDisplayPhones, resolveLeadCountry } from '../../../utils/phoneClassify';
import { safeStr, safeLeadId } from '../../utils/safeTypes';

function LeadMobileCard({
  vendor,
  selected,
  onToggleSelect,
  onClick,
  onCopyPhone,
  originLat,
  originLng,
  country = 'IN',
  isFresh = false
}) {
  const vLat = vendor.latitude ?? vendor.lat;
  const vLng = vendor.longitude ?? vendor.lng;
  const distKm = calculateHaversineKm(originLat, originLng, vLat, vLng);
  const cleanTitle = safeStr(vendor.name || vendor.title) || safeStr(vendor.category) || 'Business Establishment';
  const locality = [safeStr(vendor.locality || vendor.zone), safeStr(vendor.city || vendor.district)].filter(Boolean).join(', ');
  const effectiveCc = resolveLeadCountry(vendor, country);
  const dual = getAllDisplayPhones(vendor, effectiveCc);
  const mobObj = dual?.mobile && typeof dual.mobile === 'object' ? dual.mobile : null;
  const landObj = dual?.landline && typeof dual.landline === 'object' ? dual.landline : null;
  const mobDisplay = mobObj ? safeStr(mobObj.display) : safeStr(dual?.mobile);
  const landDisplay = landObj ? safeStr(landObj.display) : safeStr(dual?.landline);
  const primaryPhone = mobDisplay || landDisplay || safeStr(vendor.phone);
  const callHref = mobObj?.callUrl || landObj?.callUrl || (primaryPhone ? `tel:${primaryPhone.replace(/[^\d+]/g, '')}` : '');
  const srcMeta = leadSourceMeta(vendor);
  const socialCount = vendor?._socialCount ?? countSocialProfiles(vendor);
  const rating = Number(vendor.rating || vendor.stars || 0);
  const waUrl = (vendor.whatsappLink && /^https:\/\/wa\.me\//i.test(safeStr(vendor.whatsappLink)))
    ? safeStr(vendor.whatsappLink)
    : (mobObj?.whatsappUrl || (mobDisplay ? `https://wa.me/${mobDisplay.replace(/[^\d]/g, '')}` : ''));

  return (
    <div
      onClick={onClick}
      className={cx(
        'rounded-2xl border bg-white p-3.5 shadow-sm transition-all active:scale-[0.995]',
        selected ? 'border-amber-500 ring-2 ring-amber-400/25 bg-amber-50/30' : 'border-slate-200/80',
        isFresh && 'lp-row-enter'
      )}
    >
      <div className="flex items-start gap-2.5">
        <div className="pt-1" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            aria-label={`Select ${cleanTitle}`}
            className="h-5 w-5 accent-amber-600 rounded"
          />
        </div>

        <VendorAvatar vendor={vendor} />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <b className="truncate text-[14px] font-extrabold text-slate-900">{cleanTitle}</b>
                {vendor.verified !== false && <CheckCircle2 size={14} color="#059669" className="shrink-0" />}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                {vendor.category && <span className="truncate max-w-[170px] text-amber-800">{vendor.category}</span>}
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{srcMeta.short}</span>
                {rating > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                    <Star size={10} fill="currentColor" /> {rating.toFixed(1)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {locality && (
            <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-slate-500">
              <MapPin size={12} className="shrink-0 text-sky-600" />
              <span className="truncate">{locality}{distKm ? ` · ${distKm.toFixed(1)} km` : ''}</span>
            </div>
          )}

          {(mobDisplay || landDisplay || socialCount > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold">
              {mobDisplay && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-800">
                  <Smartphone size={11} /> {mobDisplay}
                </span>
              )}
              {landDisplay && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 text-sky-800">
                  <Phone size={11} /> {landDisplay}
                </span>
              )}
              {socialCount > 0 && (
                <span className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] text-amber-800">
                  {socialCount} social{socialCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 44px Touch Action Bar */}
      <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-2.5" onClick={(e) => e.stopPropagation()}>
        {callHref ? (
          <a
            href={callHref}
            className="min-h-[40px] flex items-center justify-center gap-1 rounded-xl bg-emerald-600 text-white text-[11.5px] font-bold no-underline"
          >
            <Phone size={13} /> Call
          </a>
        ) : (
          <span className="min-h-[40px] flex items-center justify-center rounded-xl bg-slate-100 text-slate-400 text-[11px] font-semibold">
            No Phone
          </span>
        )}

        {waUrl ? (
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] flex items-center justify-center gap-1 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11.5px] font-bold no-underline"
          >
            <MessageSquare size={13} /> WA
          </a>
        ) : (
          <span className="min-h-[40px] flex items-center justify-center rounded-xl bg-slate-100 text-slate-400 text-[11px] font-semibold">
            No WA
          </span>
        )}

        <button
          type="button"
          disabled={!primaryPhone}
          onClick={() => primaryPhone && onCopyPhone?.(primaryPhone, cleanTitle)}
          className="min-h-[40px] flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-[11.5px] font-bold disabled:opacity-45"
        >
          <Copy size={13} /> Copy
        </button>

        <button
          type="button"
          onClick={onClick}
          className="min-h-[40px] flex items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-[11.5px] font-bold"
        >
          <ExternalLink size={13} /> Dossier
        </button>
      </div>
    </div>
  );
}

export default memo(LeadMobileCard, (prev, next) => (
  prev.selected === next.selected &&
  prev.country === next.country &&
  prev.isFresh === next.isFresh &&
  safeLeadId(prev.vendor) === safeLeadId(next.vendor) &&
  prev.vendor === next.vendor
));
