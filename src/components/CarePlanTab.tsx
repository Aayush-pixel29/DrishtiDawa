import React, { useState } from 'react';
import { downloadMedicineAlarmsIcs } from '../engines/calendarExport';
import {
  UserCheck,
  HeartPulse,
  MessageSquare,
  Calendar,
  Trash2,
  RefreshCw,
  PlusCircle,
  Edit3,
  CheckCircle2,
  ExternalLink,
  Mail,
  AlertTriangle,
  Share2,
} from 'lucide-react';
import { PrescriptionItem } from '../data/prescriptions';
import { CaregiverProfile } from '../engines/voiceSetupParser';
import { WhatsAppAlertMessage } from '../engines/stateMachine';
import { getCaregiverPushTopic, encodeCarePlanShareUrl } from '../engines/careDatabase';

interface CarePlanTabProps {
  profile: CaregiverProfile;
  prescriptions: PrescriptionItem[];
  alerts: WhatsAppAlertMessage[];
  onEditSection: (section: 'WHO' | 'CONDITION' | 'CONTACT' | 'ADD_MED') => void;
  onRescanMedicine: (medId: string) => void;
  onExtendCourse: (medId: string, extraDays: number) => void;
  onDeleteMedicine: (medId: string) => void;
  onClearAlerts: () => void;
  onSendTestAlert?: () => void;
}

export const CarePlanTab: React.FC<CarePlanTabProps> = ({
  profile,
  prescriptions,
  alerts,
  onEditSection,
  onRescanMedicine,
  onExtendCourse,
  onDeleteMedicine,
  onClearAlerts,
  onSendTestAlert,
}) => {
  const [historyFilter, setHistoryFilter] = useState<'3D' | '7D' | '30D'>('7D');
  const [testAlertSentToast, setTestAlertSentToast] = useState(false);
  const [icsToast, setIcsToast] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const pushTopic = getCaregiverPushTopic(profile.caregiverPhone, profile.caregiverName);

  const nowMs = Date.now();
  const windowDays = historyFilter === '3D' ? 3 : historyFilter === '7D' ? 7 : 30;
  const filteredAlerts = alerts.filter((al) => {
    if (!al.isoTimestamp) return true;
    const t = Date.parse(al.isoTimestamp);
    if (!Number.isFinite(t)) return true;
    return nowMs - t <= windowDays * 86_400_000;
  });

  const handleCopyTransferLink = async () => {
    const url = encodeCarePlanShareUrl(profile, prescriptions);
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      window.prompt('Copy this Care-Plan Transfer Link to open on Elder device or Home Screen PWA:', url);
    }
  };

  return (
    <div className="flex-1 flex flex-col gap-3.5 overflow-y-auto pb-2">
      {/* 1. Patient & Caregiver Setup Card (Individual Section Retry/Edit!) */}
      <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-black text-amber-400 uppercase text-[11px]">
            Active Patient Profile (1 Patient / Phone)
          </span>
          <span className="text-[10px] text-slate-400">Tap any row to redo by voice</span>
        </div>

        <button
          type="button"
          onClick={() => onEditSection('WHO')}
          className="w-full flex items-center justify-between py-1.5 border-t border-slate-800/80 hover:text-amber-300 text-left"
        >
          <span className="text-slate-400 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-amber-400" /> Caregiver & Elder
          </span>
          <span className="font-bold text-white flex items-center gap-1.5 flex-1 min-w-0 justify-end">
            <span className="truncate">
              {profile.caregiverName
                ? `${profile.caregiverName} → ${profile.patientRelation}`
                : 'Not set yet'}
            </span>
            <Edit3 className="w-3 h-3 text-amber-400 shrink-0" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onEditSection('CONDITION')}
          className="w-full flex items-center justify-between py-1.5 border-t border-slate-800/80 hover:text-amber-300 text-left"
        >
          <span className="text-slate-400 flex items-center gap-1.5">
            <HeartPulse className="w-3.5 h-3.5 text-rose-400" /> Health Conditions
          </span>
          <span className="font-bold text-white flex items-center gap-1.5 flex-1 min-w-0 justify-end">
            <span className="truncate">{profile.patientCondition || 'Not set'}</span>
            <Edit3 className="w-3 h-3 text-amber-400 shrink-0" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onEditSection('CONTACT')}
          className="w-full flex items-center justify-between py-1.5 border-t border-slate-800/80 hover:text-amber-300 text-left"
        >
          <span className="text-slate-400 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-emerald-400" /> Alert Contact
          </span>
          <span className="font-bold text-emerald-300 flex items-center gap-1.5 flex-1 min-w-0 justify-end">
            <span className="truncate">
              {profile.caregiverPhone || profile.caregiverEmail
                ? `${profile.caregiverPhone} ${profile.caregiverEmail}`.trim()
                : 'Not set'}
            </span>
            <Edit3 className="w-3 h-3 text-amber-400 shrink-0" />
          </span>
        </button>

        {/* Real-Time Mobile Push, Zero-Server Care-Plan Transfer & Test Button */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <a
            href={`https://ntfy.sh/${pushTopic}`}
            target="_blank"
            rel="noreferrer"
            className="text-[10px] font-mono text-sky-300 hover:underline truncate max-w-[210px]"
            title="Open on caregiver phone to receive instant private push alerts"
          >
            Push: ntfy.sh/{pushTopic} ↗
          </a>
          <div className="flex items-center gap-1.5 flex-wrap">
            {prescriptions.length > 0 && (
              <button
                type="button"
                onClick={() => void handleCopyTransferLink()}
                className="px-2.5 py-1 rounded-lg bg-sky-400/20 text-sky-200 border border-sky-400/40 font-black text-[10px] flex items-center gap-1 shrink-0"
                title="Copy Care-Plan Transfer Link for iOS Home Screen PWA or Elder Phone"
              >
                <Share2 className="w-3 h-3" />
                <span>{shareCopied ? 'Link Copied ✓' : 'Sync Device Link'}</span>
              </button>
            )}
            {onSendTestAlert && (
              <button
                type="button"
                onClick={() => {
                  onSendTestAlert();
                  setTestAlertSentToast(true);
                  setTimeout(() => setTestAlertSentToast(false), 2500);
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-black text-[10px] shrink-0"
              >
                {testAlertSentToast ? 'Alert Sent ✓' : 'Test Live Alert'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Active Medicine Courses (Duration, Continue +5/+10 Days, Re-Scan, Delete) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-xs font-black uppercase text-white flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-amber-400" />
            <span>Medicine Courses ({prescriptions.length})</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {prescriptions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  downloadMedicineAlarmsIcs(prescriptions, profile.patientRelation || 'Elder');
                  setIcsToast(true);
                  setTimeout(() => setIcsToast(false), 2500);
                }}
                className="px-2.5 py-1 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/40 font-black text-[10px]"
                title="Download recurring iOS & Android Calendar alarms (works 100% offline even when phone is locked)"
              >
                {icsToast ? 'Alarms Saved ✓' : '+ OS Alarms (.ics)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onEditSection('ADD_MED')}
              className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 font-black text-[10px] flex items-center gap-1"
            >
              <PlusCircle className="w-3 h-3" />
              <span>Scan New Pill</span>
            </button>
          </div>
        </div>

        {prescriptions.length === 0 ? (
          <div className="bg-slate-950/70 border border-dashed border-slate-700 rounded-2xl p-4 text-center text-xs text-slate-400">
            No medicines scanned yet. Tap <strong>Scan New Pill</strong> to scan a real strip.
          </div>
        ) : (
          prescriptions.map((med) => {
            const totalDays = med.courseDays || 7;
            const doneDays = med.daysCompleted || (med.status === 'TAKEN' ? 1 : 0);
            const leftDays = Math.max(0, totalDays - doneDays);
            const pct = Math.min(100, Math.round((doneDays / Math.max(1, totalDays)) * 100));

            return (
              <div
                key={med.id}
                className="bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs"
              >
                <div className="flex items-start gap-2.5">
                  {med.visualSignature?.thumbnailDataUrl && (
                    <img
                      src={med.visualSignature.thumbnailDataUrl}
                      alt={med.name}
                      className="w-14 h-11 rounded-xl object-cover border border-slate-700 shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-black text-white truncate">
                        {med.name} {med.dosage}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          med.status === 'TAKEN'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-400/20 text-amber-300'
                        }`}
                      >
                        {med.status === 'TAKEN' ? '✓ TAKEN' : med.scheduledTime}
                      </span>
                    </div>
                    {med.elderNickname && (
                      <div className="text-[11px] font-bold text-amber-300 truncate">
                        Elder Hint: “{med.elderNickname}”
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 truncate">{med.purpose}</div>
                  </div>
                </div>

                {/* Course Duration Bar (3 days / 1 week / 10 days / 1 month) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold">
                    <span className="text-sky-300">
                      {totalDays}-Day Course • {leftDays} day{leftDays === 1 ? '' : 's'} remaining
                    </span>
                    <span className="text-slate-400">
                      {doneDays}/{totalDays} done
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Course Controls: Continue +5 / +10 Days, Re-Scan, or Delete (if doctor changed pill) */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onExtendCourse(med.id, 5)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-bold text-[10px]"
                  >
                    +5 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => onExtendCourse(med.id, 10)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-bold text-[10px]"
                  >
                    +10 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => onRescanMedicine(med.id)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-[10px] flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" /> Re-Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMedicine(med.id)}
                    className="ml-auto px-2 py-1 rounded-lg bg-red-950/70 hover:bg-red-800 text-red-200 font-bold text-[10px] flex items-center gap-1"
                    title="Delete if doctor changed pill or course ended"
                  >
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 3. Alert & Dose History (3 Days / 1 Week / 1 Month) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-xs font-black uppercase text-white">Alert History</span>
          <div className="flex items-center gap-1">
            {(['3D', '7D', '30D'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setHistoryFilter(f)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                  historyFilter === f
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {f === '3D' ? '3 Days' : f === '7D' ? '1 Week' : '1 Month'}
              </button>
            ))}
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={onClearAlerts}
                className="ml-1 px-2 py-0.5 rounded-md bg-slate-800 text-red-300 text-[10px] font-bold"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3 text-center text-[11px] text-slate-400">
            No dose or symptom alerts recorded in this {historyFilter === '3D' ? '3-day' : historyFilter === '7D' ? '1-week' : '1-month'} window yet.
          </div>
        ) : (
          filteredAlerts.map((al) => (
            <div
              key={al.id}
              className={`rounded-2xl p-2.5 border text-xs space-y-1 ${
                al.severity === 'EMERGENCY'
                  ? 'bg-red-950/80 border-red-500/70 text-red-100'
                  : 'bg-slate-950 border-slate-800 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between font-black">
                <span className="flex items-center gap-1 truncate">
                  {al.severity === 'EMERGENCY' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate">{al.title}</span>
                </span>
                <span className="text-[10px] text-slate-400 shrink-0">{al.timestamp}</span>
              </div>
              <p className="text-[11px] text-slate-300">{al.body}</p>
              <div className="flex items-center gap-2 pt-1">
                {al.whatsappDeepLink && (
                  <a
                    href={al.whatsappDeepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-black text-[10px] flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" /> WhatsApp
                  </a>
                )}
                {al.emailFallbackLink && (
                  <a
                    href={al.emailFallbackLink}
                    className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-bold text-[10px] flex items-center gap-1"
                  >
                    <Mail className="w-3 h-3" /> Email
                  </a>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
