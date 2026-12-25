import React, { useEffect, useRef, useState } from 'react';
import { EmployeeUser } from '../types/erp';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { getPrintFontStack } from '../services/unifiedPrintStyleService';
import { useLanguage } from '../i18n/LanguageContext';

export interface ReportPrintPreviewModalProps {
  isOpen: boolean;
  documentTitle: string;
  branchTitle: string;
  branchId?: string;
  currentUser: EmployeeUser;
  sourceRef: React.RefObject<HTMLElement | null>;
  defaultOrientation?: 'landscape' | 'portrait';
  dir?: 'ltr' | 'rtl';
  onClose: () => void;
}

export const ReportPrintPreviewModal: React.FC<ReportPrintPreviewModalProps> = ({
  isOpen,
  documentTitle,
  branchTitle,
  branchId,
  currentUser,
  sourceRef,
  defaultOrientation = 'landscape',
  dir = 'ltr',
  onClose,
}) => {
  const { t } = useLanguage();
  const [formatId, setFormatId] = useState<'a4_landscape' | 'a4_portrait'>(
    defaultOrientation === 'portrait' ? 'a4_portrait' : 'a4_landscape'
  );
  const [snapshotHtml, setSnapshotHtml] = useState<string>('');
  const previewContentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormatId(defaultOrientation === 'portrait' ? 'a4_portrait' : 'a4_landscape');
    const html = sourceRef.current?.innerHTML || '';
    setSnapshotHtml(html);
  }, [isOpen, defaultOrientation, sourceRef]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isLandscape = formatId === 'a4_landscape';
  const activePaperLabel = isLandscape ? 'A4 Landscape' : 'A4 Portrait';
  const pageCss = isLandscape ? 'size: A4 landscape; margin: 7mm;' : 'size: A4 portrait; margin: 8mm;';

  const handlePrintNow = () => {
    const targetEl = previewContentRef.current || sourceRef.current;
    if (!targetEl) return;
    printElementInHiddenIframe(targetEl, {
      title: documentTitle,
      pageCss,
      dir,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <UnifiedPrintModalChrome
          documentTitle={documentTitle}
          branchTitle={branchTitle}
          branchId={branchId}
          currentUser={currentUser}
          printerKind="bill"
          activePaperLabel={activePaperLabel}
          formatOptions={[
            { id: 'a4_landscape', label: t('A4 Landscape') },
            { id: 'a4_portrait', label: t('A4 Portrait') },
          ]}
          activeFormatId={formatId}
          onSelectFormat={(id) => setFormatId(id === 'a4_portrait' ? 'a4_portrait' : 'a4_landscape')}
          onPrint={handlePrintNow}
          onClose={onClose}
        />

        <div className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950 p-3 sm:p-5">
          <div
            ref={previewContentRef}
            dir={dir}
            style={{ fontFamily: getPrintFontStack() }}
            className={`mx-auto bg-white text-slate-900 rounded-xl border border-slate-300 shadow-sm p-4 sm:p-5 ${
              isLandscape ? 'max-w-[1060px]' : 'max-w-[780px]'
            }`}
            dangerouslySetInnerHTML={{ __html: snapshotHtml }}
          />
        </div>
      </div>
    </div>
  );
};
