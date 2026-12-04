import { useEffect, useState } from 'react';

/**
 * 读取 CSS 自定义属性的实际值。
 *
 * 为什么需要：ECharts 绘制到 canvas，**不解析 CSS 变量**。
 * 直接写 `color: 'var(--info-solid)'` 会被当成非法颜色，最终渲染为黑色。
 * 必须取计算后的实际色值，并在主题切换时重新取值。
 */
export function useCssVar(name: string, fallback: string): string {
  const [value, setValue] = useState(fallback);

  useEffect(() => {
    const read = () => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      setValue(raw || fallback);
    };
    read();
    // 主题切换通过 <html data-theme> 变更，监听属性变化即可重新取值。
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, [name, fallback]);

  return value;
}

/** 一次读取多个变量，避免多次订阅。 */
export function useCssVars<K extends string>(names: Record<K, string>): Record<K, string> {
  const [values, setValues] = useState<Record<K, string>>(() => ({ ...names }));

  useEffect(() => {
    const read = () => {
      const styles = getComputedStyle(document.documentElement);
      const next = {} as Record<K, string>;
      for (const key of Object.keys(names) as K[]) {
        const raw = styles.getPropertyValue(names[key]).trim();
        next[key] = raw || names[key];
      }
      setValues(next);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
    // names 是字面量对象，按引用比较足够稳定
  }, [JSON.stringify(names)]);

  return values;
}
