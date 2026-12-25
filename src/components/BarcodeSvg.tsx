import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

export const UNIFIED_LABEL_FONT_FAMILY =
  "'Noto Sans', 'Noto Sans Arabic', system-ui, -apple-system, sans-serif";

interface BarcodeSvgProps {
  value: string;
  format?: 'CODE128' | 'EAN13' | 'UPC';
  width?: number;
  height?: number;
  margin?: number;
  align?: 'left' | 'center';
  displayValue?: boolean;
  fontSize?: number;
  fontWeight?: number;
  className?: string;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  format = 'CODE128',
  width = 1.4,
  height = 36,
  margin = 2,
  align = 'center',
  displayValue = true,
  fontSize = 10,
  fontWeight = 600,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const cleanValue = (value || '').trim() || '000001';

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !cleanValue) return;
    const opts = {
      width,
      height,
      displayValue: false,
      margin,
      marginTop: 0,
      marginBottom: 0,
      background: '#ffffff',
      lineColor: '#000000',
    };
    try {
      JsBarcode(svgEl, cleanValue, { format, ...opts });
    } catch (e) {
      try {
        JsBarcode(svgEl, cleanValue, { format: 'CODE128', ...opts });
      } catch (fallbackErr) {
        console.warn('Barcode render fallback:', e, fallbackErr);
      }
    }
    svgEl.setAttribute(
      'preserveAspectRatio',
      align === 'left' ? 'xMinYMid meet' : 'xMidYMid meet'
    );
  }, [cleanValue, format, width, height, margin, align]);

  if (!cleanValue) return null;

  return (
    <div
      dir="ltr"
      className={`inline-flex flex-col ${
        align === 'left' ? 'items-start' : 'items-center'
      } justify-center max-w-full ${className}`}
      style={{ fontFamily: UNIFIED_LABEL_FONT_FAMILY }}
    >
      <svg
        ref={svgRef}
        className="barcode-svg max-w-full block"
        style={{
          shapeRendering: 'crispEdges',
          height: `${height}px`,
          width: 'auto',
          maxWidth: '100%',
        }}
      />
      {displayValue && (
        <span
          className="text-black leading-none tracking-[0.06em] max-w-full truncate ltr-keep"
          style={{
            fontFamily: UNIFIED_LABEL_FONT_FAMILY,
            fontWeight,
            fontSize: `${fontSize}px`,
            fontVariantNumeric: 'tabular-nums',
            marginTop: '1px',
          }}
        >
          {cleanValue}
        </span>
      )}
    </div>
  );
};



