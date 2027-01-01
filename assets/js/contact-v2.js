(() => {
  'use strict';

  const form = document.querySelector('[data-contact-form]');
  const dialog = document.querySelector('[data-contact-confirm]');
  const summary = document.querySelector('[data-confirm-summary]');
  const errorBox = document.querySelector('[data-form-error]');
  const prefillNotice = document.querySelector('[data-prefill-notice]');

  if (!form || !dialog || !summary) return;

  const INQUIRY_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbzXH_ZrKcOxw5o1FluVtyZ0TaH-uD388PP_BS_gYYCt9VnQhAtT2CXgVoLOcVIse9GFAA/exec';
  const draftKey = 'airadmin8-contact-draft-v1';
  const submissionKey = 'airadmin8-contact-submission-v1';
  const params = new URLSearchParams(window.location.search);

  const source = {
    product: params.get('product') || '',
    maker: params.get('maker') || '',
    service: params.get('service') || '',
    theme: params.get('theme') || '',
    caseId: params.get('case') || '',
    useCase: params.get('use_case') || '',
    message: params.get('message') || '',
    request: params.get('request_type') || '',
    options: params.get('go2_options') || '',
    confirmed: false,
  };

  const catalog = {'unitree-g1-d':'Unitree G1-D','agibot-g2':'AgiBot G2',
    'unitree-go2-edu':'Unitree Go2','agibot-x2-edu':'AgiBot X2 EDU'};
  if (params.get('from_hikari') === '1') {
    for (const key of Object.keys(source)) source[key] = '';
    // Read only the confirmed, short-lived handoff in this tab. No chat transcript or URL payload.
    try {
      const h = JSON.parse(sessionStorage.getItem('aa8-selected-task') || 'null');
      if(h && h.confirmed === true && Date.now() >= h.at && Date.now()-h.at < 900000
          && Array.isArray(h.ids) && h.ids.length <= 2 && h.ids.every(id=>Object.hasOwn(catalog,id))) {
        source.confirmed = true;
        source.product = [...new Set(h.ids)].map(id=>catalog[id]).join(' / ');
        source.useCase = String(h.summary||'').trim().slice(0,400);
      }
    } catch { /* Manual consultation is always available. */ }
  }
  const sourceConfig = {
    sdk: { category: 'SDK・ROS・開発環境', label: '開発環境' },
    materials: { category: '導入条件整理', label: '資料請求' },
    education: { category: '導入条件整理', label: '研究・教育' },
    'after-sales': {category:'初期設定・保守', label:'購入後のご相談'},
    poc: { category: 'PoC設計', label: 'PoC設計' },
    'university-procurement': { category: '見積・大学購買', label: '大学購買支援' },
    'vla-data-collection': { category: 'VLA・模倣学習データ収集', label: 'VLA・模倣学習データ収集' },
    data: { category: 'VLA・模倣学習データ収集', label: 'データ収集・VLA' },
    'technical-review': { category: 'SDK・ROS・開発環境', label: '技術条件確認' },
    'multi-brand-comparison': { category: '製品比較・選定', label: '複数メーカー比較' },
    'checklist-review': { category: '導入条件整理', label: '導入前チェック結果' },
    'company-inquiry': { category: '会社・協業相談', label: '会社・協業相談' },
    'case-based-consultation': { category: '導入条件整理', label: '事例ベース相談' },
    inspection: { category: '導入条件整理', label: '巡回・点検' },
    transport: { category: '導入条件整理', label: '搬送' },
    manipulation: { category: '導入条件整理', label: '把持・操作' },
    'lab-automation': { category: 'PoC設計', label: '実験室自動化' },
    'use-case-review': { category: '導入条件整理', label: '用途からの条件整理' },
  };

  const caseLabels = {
    'keio-selection': '大学研究向け選定・納品支援事例',
  };

  // Legacy versions retained a token even after a completed submission.
  // An absent draft means there is no pending submission to retry.
  if (!localStorage.getItem(draftKey)) sessionStorage.removeItem(submissionKey);
  const restored = restoreDraft();
  applyPrefill(restored);
  installDraftControls();
  const confirmError = dialog.querySelector('[data-confirm-error]');
  const backButton = dialog.querySelector('[data-confirm-back]');
  // The protected Vercel review site is not an intake endpoint.
  const isReview = /\.vercel\.app\.?$/i.test(location.hostname);
  if (isReview) {
    const hint = dialog.querySelector('.confirm-dialog-header p');
    if (hint) hint.textContent = 'プレビューでは入力内容の確認まで行えます。受付やメール送信は行いません。';
    const send = dialog.querySelector('[data-confirm-send]');
    if (send) {
      send.disabled = true;
      send.textContent = 'プレビューのため送信不可';
    }
  }
  let submitted = false;

  // Derive the receipt and the confirmation from the same explicit choices.
  const campus = form.querySelector('[data-campus]');
  const modelActions = form.querySelector('[data-edit-models]');
  const productInput = form.elements.namedItem('product');
  const categoryInput = form.elements.namedItem('category');
  const school = 'university-procurement';
  function syncIntent() {
    const category = categoryInput.value;
    const service = form.elements.namedItem('source_service');
    const specific = Object.hasOwn(sourceConfig,source.service) && sourceConfig[source.service].category;
    if (specific && category !== specific) {
      service.value = '';
      if (prefillNotice) prefillNotice.hidden = true;
    }
    const academic = service.value === school && category === '見積・大学購買';
    campus.hidden = !academic;
    campus.querySelectorAll('input,select').forEach(input => {
      input.disabled = !academic;
      if (!academic) input.value = '';
    });
    if (source.service === school && !academic) {
      categoryInput.querySelector('option[value="見積・大学購買"]').textContent = '見積依頼';
    }
    const choice = productInput.value.trim();
    const original = choice === source.product;
    const makers = selectedMakers(choice, original);
    form.elements.namedItem('source_product').value = original || makers ? choice : '';
    form.elements.namedItem('source_maker').value = makers;
    if (!original && prefillNotice) prefillNotice.hidden = true;
    const models = choice.split(' / ');
    if (service.value === 'multi-brand-comparison' && (!makers || models.length < 2)) service.value = '';
    if (modelActions.dataset.choice === choice) return;
    modelActions.dataset.choice = choice;
    modelActions.replaceChildren();
    modelActions.hidden = !makers || !choice;
    if (!makers || !choice) return;
    for (const model of models) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button secondary';
      remove.textContent = model + ' を外す';
      remove.onclick = () => {
        productInput.value = models.filter(name => name !== model).join(' / ');
        productInput.dispatchEvent(new Event('change',{bubbles:true}));
        productInput.focus();
      };
      modelActions.append(remove);
    }
  }
  function inquiryNote(values) {
    const fields = [['type','形態',''],['groups','班数','班'],['units','希望台数','台'],
      ['docs','必要書類',''],['date','検収希望日','']];
    const details = fields.flatMap(([key,name,suffix]) => {
      const value = values.get('campus_' + key)?.trim();
      return value ? [name + '：' + value + suffix] : [];
    });
    return [values.get('message'), ...details].filter(Boolean).join('\n');
  }
  syncIntent();
  form.addEventListener('reset', () => queueMicrotask(syncIntent));
  form.addEventListener('change', syncIntent);
  productInput.addEventListener('input', syncIntent);
  let pendingDraft;
  function cancelDraftTimer() {
    clearTimeout(pendingDraft);
    pendingDraft = undefined;
  }
  form.addEventListener('input', () => {
    cancelDraftTimer();
    pendingDraft = setTimeout(saveDraft, 350);
  });
  form.addEventListener('change', saveDraft);
  // Flush only outstanding edits. Opening a prefilled URL is not an edit.
  window.addEventListener('pagehide', () => {
    if (pendingDraft !== undefined) saveDraft();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (inquiryInFlight || submitted || dialog.open) return;
    if (!validateForm()) return;
    saveDraft();
    renderSummary();
    if (confirmError) confirmError.hidden = true;
    dialog.showModal();
  }, true);

  // Do not enable the native form before its submit handler is installed.
  form.querySelector('.contact-submit')?.removeAttribute('disabled');
  dialog.addEventListener('cancel', (event) => {
    if (inquiryInFlight) event.preventDefault();
  });
  backButton?.addEventListener('click', () => {
    if (!inquiryInFlight) dialog.close();
  });
  dialog.querySelector('[data-confirm-send]')?.addEventListener('click', submitInquiry);

  dialog.addEventListener('click', (event) => {
    const box = dialog.getBoundingClientRect();
    const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    if (event.target === dialog && outside && !inquiryInFlight) dialog.close();
  });

  let inquiryInFlight = false;

  function submitInquiry() {
    if (isReview || inquiryInFlight || submitted || !dialog.open) return;
    if (confirmError) confirmError.hidden = true;
    const sendButton = dialog.querySelector('[data-confirm-send]');
    if (!validateForm()) {
      dialog.close();
      return;
    }

    const submissionToken = getOrCreateSubmissionToken();
    const responseToken = createToken('response');
    const payload = { ...buildPayload(submissionToken), response_token: responseToken };
    // Never show the previous receipt for a new, still pending request.
    try {
      sessionStorage.removeItem('airadmin8-confirmed-inquiry-receipt-v1');
      sessionStorage.removeItem('aa8-new-receipt');
    }
    catch (_) { /* The receipt cache is optional. */ }
    inquiryInFlight = true;
    setSendingState(sendButton, true);

    // Google Apps Script returns an HTML postMessage acknowledgement. Do not
    // use sendBeacon: queued is not equivalent to persisted.
    const frameName = `aa8-inquiry-${Date.now()}`;
    const iframe = document.createElement('iframe');
    const postForm = document.createElement('form');
    iframe.name = frameName;
    iframe.hidden = true;
    iframe.setAttribute('aria-hidden', 'true');
    postForm.method = 'POST';
    postForm.action = INQUIRY_WEB_APP_URL;
    postForm.target = frameName;
    postForm.hidden = true;
    postForm.acceptCharset = 'UTF-8';

    Object.entries(payload).forEach(([name, value]) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = String(value ?? '');
      postForm.appendChild(input);
    });

    let completed = false;
    const cleanup = () => {
      window.removeEventListener('message', onResponse);
      clearTimeout(timeout);
      postForm.remove();
      iframe.remove();
      inquiryInFlight = false;
      setSendingState(sendButton, false);
    };
    const fail = (message) => {
      if (completed) return;
      completed = true;
      cleanup();
      // A modal makes the page-level error inert. Report in the visible layer.
      const alert = (dialog.open && confirmError) || errorBox;
      if (alert) {
        alert.hidden = false;
        alert.textContent = message;
        alert.scrollIntoView({ block: 'nearest' });
      }
      if (dialog.open) sendButton?.focus({ preventScroll: true });
      // Keep the pending draft and token. Only a receipt confirms success.
    };
    const onResponse = (event) => {
      // Only accept a response from the iframe created for this submission.
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== 'https://script.google.com' &&
          !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/i.test(event.origin) &&
          event.origin !== 'https://script.googleusercontent.com') return;
      const data = event.data;
      if (!data || data.type !== 'aa8-inquiry-response' ||
          data.responseToken !== responseToken) return;
      if (data.ok !== true || !['string', 'number'].includes(typeof data.inquiryId) ||
          !String(data.inquiryId || '').trim()) {
        fail('送信を確認できませんでした。入力内容を保持しています。時間をおいて再試行してください。');
        return;
      }
      if (completed) return;
      completed = true;
      submitted = true;
      if (params.get('from_hikari') === '1') sessionStorage.removeItem('aa8-selected-task');
      cleanup();
      sessionStorage.removeItem(submissionKey);
      localStorage.removeItem(draftKey);
      const destination = new URL('/contact-thanks.html', window.location.origin);
      // Only the acknowledged form can mark a fresh receipt in this tab.
      sessionStorage.setItem('aa8-new-receipt', JSON.stringify({
        id: String(data.inquiryId).trim(), at: Date.now()
      }));
      destination.searchParams.set('status', 'success');
      destination.searchParams.set('inquiry_id', data.inquiryId);
      window.location.assign(destination.toString());
    };
    const timeout = setTimeout(() => fail('送信結果を確認できませんでした。入力内容を保持しています。時間をおいて再試行してください。'), 20000);
    window.addEventListener('message', onResponse);
    document.body.appendChild(iframe);
    document.body.appendChild(postForm);
    try {
      postForm.submit();
    } catch (error) {
      fail('送信できませんでした。入力内容を保持しています。再試行してください。');
    }
  }

  function getOrCreateSubmissionToken() {
    const existing = sessionStorage.getItem(submissionKey);
    if (existing) return existing;

    const token = createToken('submission');
    sessionStorage.setItem(submissionKey, token);
    return token;
  }

  function buildPayload(submissionToken) {
    const values = new FormData(form);
    return {
      category: values.get('category') || '',
      organization: values.get('organization') || '',
      name: values.get('name') || '',
      email: values.get('email') || '',
      phone: values.get('phone') || '',
      product: values.get('product') || '',
      use_case: values.get('use_case') || '',
      budget: values.get('budget') || '',
      schedule: values.get('schedule') || '',
      development: values.get('development') || '',
      message: inquiryNote(values),
      source_page: values.get('source_page') || window.location.href,
      source_product: values.get('source_product') || '',
      source_maker: values.get('source_maker') || '',
      source_service: values.get('source_service') || '',
      source_theme: values.get('source_theme') || '',
      source_case: values.get('source_case') || '',
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
      ga_client_id: getGaClientId(),
      submission_token: submissionToken,
      response_token: '',
      website: '',
    };
  }

  function createToken(prefix) {
    if (window.crypto?.randomUUID) return `${prefix}-${window.crypto.randomUUID()}`;
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function getGaClientId() {
    const match = document.cookie.match(/(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)/);
    return match ? match[1] : '';
  }

  function setSendingState(button, sending) {
    if (backButton) backButton.disabled = sending;
    if (!button) return;
    button.disabled = sending;
    button.setAttribute('aria-busy', String(sending));
    button.textContent = sending ? '送信中…' : 'この内容で送信する';
  }

  function installDraftControls() {
    const anchor = prefillNotice?.parentElement ? prefillNotice : form;
    const panel = document.createElement('div');
    panel.className = 'contact-draft-panel';
    panel.dataset.contactDraftPanel = '';
    panel.innerHTML = `
      <div>
        <strong>入力内容はこの端末に自動保存されます。</strong>
        <span data-contact-draft-status>未保存</span>
      </div>
      <button type="button" data-contact-draft-clear>下書きを消去</button>`;

    if (anchor === form) form.prepend(panel);
    else anchor.insertAdjacentElement('afterend', panel);

    panel.querySelector('[data-contact-draft-clear]')?.addEventListener('click', () => {
      if (!window.confirm('保存した下書きと現在の入力内容を消去しますか？')) return;
      cancelDraftTimer();
      localStorage.removeItem(draftKey);
      sessionStorage.removeItem(submissionKey);
      form.reset();
      applyPrefill();
      updateDraftStatus('下書きを消去しました。');
    });

    updateDraftStatus(restored ? '保存済みの下書きを復元しました。' : '入力すると自動保存されます。');
  }

  function saveDraft() {
    cancelDraftTimer();
    if (submitted) return; // Ignore a delayed input event after acknowledgement.
    const payload = {};
    [...form.elements].forEach((field) => {
      if (!field.name || field.type === 'hidden' || field.name === 'privacy' || field.disabled) return;
      payload[field.name] = field.value;
    });

    const hasContent = Object.values(payload).some((value) => String(value || '').trim());
    if (!hasContent) {
      localStorage.removeItem(draftKey);
      updateDraftStatus('入力すると自動保存されます。');
      return;
    }

    localStorage.setItem(draftKey, JSON.stringify({ savedAt: Date.now(), values: payload, context: JSON.stringify(source) }));
    updateDraftStatus('この端末に保存しました。');
  }

  function restoreDraft() {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw);
      // A saved product draft must not seed another model, service or explicit handoff.
      if (draft.context !== JSON.stringify(source) &&
          (draft.context || Object.values(source).some(Boolean) || params.has('from_hikari'))) {
        sessionStorage.removeItem(submissionKey);
        return false;
      }
      if (params.has('from_hikari') && !source.confirmed) return false;
      Object.entries(draft.values || {}).forEach(([name, value]) => {
        const field = form.elements.namedItem(name);
        if (field && typeof value === 'string') field.value = value;
      });
      return true;
    } catch (error) {
      localStorage.removeItem(draftKey);
    }
  }

  function updateDraftStatus(message) {
    const status = document.querySelector('[data-contact-draft-status]');
    if (status) status.textContent = message;
  }

  // Product Factory CTA preserves the canonical source_page, not merely
  // the preview/referrer address. Never accept arbitrary external URL values.
  function verifiedSourcePage() {
    const requested = params.get('source_page');
    if (requested) {
      try {
        const url = new URL(requested);
        if (url.origin === 'https://robotics.air-admin8.co.jp' &&
            /^\/products\/[a-z0-9-]+\.html$/.test(url.pathname) &&
            !url.search && !url.hash && !url.username && !url.password) {
          return url.href;
        }
      } catch (error) {
        // Invalid untrusted source_page: preserve legacy referrer fallback.
      }
    }
    return document.referrer || window.location.href;
  }

  // Some guide and comparison links carry the exact model names without a maker.
  // Resolve only the existing four-product selection, never arbitrary typed text.
  function selectedMakers(choice = source.product, original = true) {
    const names = choice.split(' / ');
    if (names.length > 3 || new Set(names).size !== names.length) return '';
    if (original && source.maker && names.length === 1 && !Object.values(catalog).includes(choice)
        && !choice.startsWith('Unitree Go2')) return source.maker;
    const known = Object.values(catalog);
    const makers = new Set();
    for (const name of names) {
      if (!known.includes(name) && !/^Unitree Go2 (?:AIR|PRO|R&D(?: Plus)?)$/.test(name)) return '';
      makers.add(name.split(' ')[0]);
    }
    return [...makers].join(' / ');
  }

  function applyPrefill(keepEdits = false) {
    const productField = form.elements.namedItem('product');
    const categoryField = form.elements.namedItem('category');
    const useCaseField = form.elements.namedItem('use_case');
    const messageField = form.elements.namedItem('message');
    const sourceMap = {
      source_product: source.product,
      source_maker: selectedMakers(),
      source_service: source.service,
      source_theme: source.theme,
      source_case: source.caseId,
      source_page: verifiedSourcePage(),
    };

    Object.entries(sourceMap).forEach(([name, value]) => {
      const field = form.elements.namedItem(name);
      if (field) field.value = value;
    });

    if (productField && source.product && !keepEdits) productField.value = source.product;
    if (productField && !keepEdits && source.maker && !source.service && !productField.value) productField.value = source.maker;
    if (useCaseField && !keepEdits && source.useCase) useCaseField.value = source.useCase;
    if (messageField && !keepEdits && source.message) messageField.value = source.message;

    // An ordinary quote has no university service. Preserve the established
    // wire category for intake; never infer an edition from the legacy catalog ID.
    if (source.confirmed && categoryField) {
      if (!keepEdits) categoryField.value = '製品比較・選定';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '引き継いだ機種と用途を取り消す';
      reset.addEventListener('click', () => {
        productField.value = ''; useCaseField.value = ''; categoryField.value = '';
        form.elements.namedItem('source_product').value = '';
        form.elements.namedItem('source_maker').value = '';
        if(prefillNotice) prefillNotice.hidden = true;
        sessionStorage.removeItem('aa8-selected-task');
        history.replaceState(null,'',location.pathname);
        source.product='';source.useCase='';source.confirmed=false;
        params.delete('from_hikari');
        sessionStorage.removeItem(submissionKey);
        productField.dispatchEvent(new Event('change',{bubbles:true}));
        saveDraft();reset.remove();productField.focus();
      });
      if (!form.querySelector('[data-handoff-clear]')) {
        reset.dataset.handoffClear = 'true';
        productField.closest('label').after(reset);
      }
    }
    const plainQuote = !source.service && source.request === 'quote';
    const requestOption = categoryField?.querySelector('option[value="見積・大学購買"]');
    if(requestOption) requestOption.textContent = source.service === 'university-procurement' ? '大学購買の見積依頼' : '見積依頼';
    const config = plainQuote
      ? { category: '見積・大学購買', label: 'お見積もり' }
      : sourceConfig[source.service] || sourceConfig[source.theme];
    if (!keepEdits && categoryField && config?.category) categoryField.value = config.category;
    // Product-only consultation links have no service code. Preselect a reversible
    // default without replacing an existing user-selected draft category.
    else if (!keepEdits && categoryField && !categoryField.value && source.product) {
      categoryField.value = '導入条件整理';
    }

    if (!keepEdits && source.caseId && useCaseField && !useCaseField.value) {
      useCaseField.value = `${caseLabels[source.caseId] || source.caseId}を参考に、同様の条件整理を希望`;
    }

    const label = config?.label;
    const maker = source.maker && !source.product.startsWith(source.maker + ' ') ? source.maker : '';
    const labels = [source.product, maker, label, caseLabels[source.caseId]].filter(Boolean);
    if (keepEdits && prefillNotice) {
      prefillNotice.hidden = false;
      prefillNotice.textContent = 'この相談の下書きを復元しました。内容をご確認ください。';
    } else if (labels.length && prefillNotice) {
      prefillNotice.hidden = false;
      prefillNotice.textContent = `前のページから「${labels.join('・')}」を引き継ぎました。内容は自由に変更できます。`;
    }
  }

  function validateForm() {
    const requiredFields = [...form.querySelectorAll('[required]')];
    let firstInvalid = null;

    requiredFields.forEach((field) => {
      const invalid = field.type === 'checkbox' ? !field.checked : !String(field.value || '').trim();
      field.setAttribute('aria-invalid', String(invalid));
      if (invalid && !firstInvalid) firstInvalid = field;
    });

    const email = form.elements.namedItem('email');
    if (email && email.value && !email.validity.valid) {
      email.setAttribute('aria-invalid', 'true');
      firstInvalid ||= email;
    }

    for (const field of campus.querySelectorAll('input:enabled')) {
      field.setAttribute('aria-invalid',String(!field.validity.valid));
      if (!field.validity.valid) firstInvalid ||= field;
    }
    if (firstInvalid) {
      if (errorBox) {
        errorBox.hidden = false;
        errorBox.textContent = '必須項目とメールアドレス、入力した数値・日付をご確認ください。';
      }
      firstInvalid.focus();
      return false;
    }

    if (errorBox) errorBox.hidden = true;
    return true;
  }

  function renderSummary() {
    const values = new FormData(form);
    const rows = [
      ['相談区分', form.elements.namedItem('category')?.selectedOptions?.[0]?.textContent || values.get('category')],
      ['製品・メーカー', values.get('product') || '未定'],
      ['研究・業務用途', values.get('use_case')],
      ['大学・会社名', values.get('organization')],
      ['お名前', values.get('name')],
      ['メール', values.get('email')],
      ['電話番号', values.get('phone') || '未記入'],
      ['予算感', values.get('budget') || '未定'],
      ['希望時期', values.get('schedule') || '未定'],
      ['SDK・開発環境', values.get('development') || '未記入'],
      ['補足', inquiryNote(values) || '未記入'],
    ];

    summary.innerHTML = `<dl>${rows.map(([term, value]) => `<div><dt>${escapeHtml(String(term))}</dt><dd>${escapeHtml(String(value || ''))}</dd></div>`).join('')}</dl>`;
  }

  function escapeHtml(value) {
    return value.replace(/[&<>'"]/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
    }[character]));
  }
})();
