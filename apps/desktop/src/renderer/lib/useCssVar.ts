import { useEffect, useState } from 'react';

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
