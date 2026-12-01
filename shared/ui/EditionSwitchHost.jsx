import React, { useEffect, useState } from 'react';
import EditionCompareModal from './EditionCompareModal';
import { isMasterRuntime } from '../../client/src/v2/utils/editionSwitch';

/**
 * One modal, mounted at the app root, so every Client/Master switch in the
 * landing bar, headers, command palette, auth routes and CTA cards explains
 * the two editions before moving the operator.
 */
export default function EditionSwitchHost() {
  const [request, setRequest] = useState(null);

  useEffect(() => {
    const onRequest = (event) => {
      const target = event?.detail?.target;
      if (target !== 'client' && target !== 'master') return;
      setRequest({ target, context: event.detail.context || {} });
    };
    window.addEventListener('scraper:request-edition', onRequest);
    return () => window.removeEventListener('scraper:request-edition', onRequest);
  }, []);

  const current = isMasterRuntime() ? 'master' : 'client';

  return (
    <EditionCompareModal
      isOpen={Boolean(request)}
      currentEdition={current}
      targetEdition={request?.target || 'master'}
      context={request?.context || {}}
      onClose={() => setRequest(null)}
    />
  );
}
