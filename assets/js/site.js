(() => {
  'use strict';

  // ------------------------------------------------------------
  // 計測基盤
  // GA4 Measurement ID: G-XJYBMMPWWX
  // GT-5NXF29HN はGoogle tag IDであり、GTMコンテナIDではない。
  // 本サイトではGA4のgtag.jsのみを読み込み、個人情報は送信しない。
  // ------------------------------------------------------------
  initialiseAnalytics();

  function initialiseAnalytics() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() {
      window.dataLayer.push(arguments);
    };

    if (!document.querySelector('script[data-ga4-loader]')) {
      const gaScript = document.createElement('script');
      gaScript.async = true;
      gaScript.src = 'https://www.googletagmanager.com/gtag/js?id=G-XJYBMMPWWX';
      gaScript.dataset.ga4Loader = 'true';
      document.head.appendChild(gaScript);

      window.gtag('js', new Date());
      window.gtag('config', 'G-XJYBMMPWWX', {
        anonymize_ip: true,
        send_page_view: true,
      });
    }
  }

  function trackEvent(eventName, parameters = {}) {
    const safeParameters = {
      page_path: window.location.pathname,
      ...parameters,
    };

    window.dataLayer?.push({ event: eventName, ...safeParameters });
    window.gtag?.('event', eventName, safeParameters);
  }

  // ------------------------------------------------------------
  // モバイルナビゲーション
  // ------------------------------------------------------------
  const menuButton = document.querySelector('.site-header .menu');
  const navigation = document.querySelector('.site-header .nav');
  const corporateShell = document.body.classList.contains('aa8-corporate-v1');

  if (menuButton && navigation) {
    const setMenuOpen = (open, restoreFocus = false) => {
      navigation.classList.toggle('open', open);
      menuButton.setAttribute('aria-expanded', String(open));
      if (corporateShell) {
        document.body.classList.toggle('aa8-corporate-menu-open', open);
        menuButton.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
      }
      if (restoreFocus) menuButton.focus();
    };

    menuButton.addEventListener('click', () => {
      setMenuOpen(!navigation.classList.contains('open'));
    });

    navigation.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setMenuOpen(false));
    });

    document.addEventListener('keydown', (event) => {
      if (!navigation.classList.contains('open')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false, true);
        return;
      }
      if (!corporateShell || event.key !== 'Tab') return;
      const links = [...navigation.querySelectorAll('a[href]')]
        .filter((node) => node.getClientRects().length);
      const order = [menuButton, ...links];
      if (order.length < 2) return;
      const first = order[0], last = order[order.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    });

    if (corporateShell) {
      const desktop = window.matchMedia('(min-width:1024px)');
      const closeAtDesktop = () => { if (desktop.matches) setMenuOpen(false); };
      if (typeof desktop.addEventListener === 'function')
        desktop.addEventListener('change', closeAtDesktop);
      closeAtDesktop();
    }
  }

  // ------------------------------------------------------------
  // 共通クリック計測
  // ------------------------------------------------------------
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;

    const href = link.getAttribute('href') || '';
    const label = link.textContent.trim().slice(0, 80);

    if (href.startsWith('mailto:')) {
      trackEvent('email_click', { link_label: label });
    } else if (link.matches('.nav-cta, .button, .product-consult-link')) {
      trackEvent('cta_click', { link_label: label, link_url: href });
    } else if (link.target === '_blank' || /^https?:\/\//.test(href)) {
      trackEvent('outbound_click', { link_label: label, link_url: href });
    }
  });

  // ------------------------------------------------------------
  // 製品カード
  // 製品情報は data/products.json を唯一の主データとして扱う。
  // 公開HTMLに事前描画済みの場合は、その内容をそのまま利用する。
  // ------------------------------------------------------------
  document.querySelectorAll('[data-product-list]').forEach(async (root) => {
    const hasPrerenderedCards = root.dataset.prerenderedProducts === 'true'
      && root.querySelector('.research-product-card');

    if (hasPrerenderedCards) {
      initialiseProductFilter(root);
      return;
    }

    try {
      const response = await fetch(root.dataset.source || 'data/products.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();
      const limit = Number(root.dataset.limit || 0);
      const excluded = new Set((root.dataset.excludeProducts || '').split(/\s+/).filter(Boolean));
      const products = data.products.filter((item) => item.visibility === 'public' && !excluded.has(item.id));
      const featured = (root.dataset.featuredProducts || '').trim().split(/\s+/).filter(Boolean);
      const publicById = new Map(products.map((item) => [item.id, item]));
      const visibleProducts = featured.length
        ? featured.map((id) => publicById.get(id)).filter(Boolean)
        : limit > 0 ? products.slice(0, limit) : products;

      root.innerHTML = visibleProducts.map((item) => {
        const filterGroups = (item.filterGroups || [item.categoryId]).join(' ');
        const featureLabels = (item.featureLabels || []).slice(0, 4);
        const useLabels = (item.useLabels || []).slice(0, 4);
        const placeholderLabel = item.imageStatus === 'placeholder'
          ? '<span class="image-note">参考イメージ</span>'
          : '';
        const note = item.note
          ? `<p class="product-note">${item.note}</p>`
          : '';

        return `
          <article id="${item.id}" class="product-card research-product-card" data-product-groups="${filterGroups}" data-product-maker="${item.manufacturerId}">
            <a class="product-visual" href="${item.detailPage}" tabindex="-1" aria-label="${item.name}の詳細を見る">
              <img src="${item.image}" alt="${item.imageAlt || `${item.name}の製品イメージ`}" loading="lazy">
              ${placeholderLabel}
            </a>
            <div class="product-body">
              <div class="product-topline">
                <p class="product-maker">${item.manufacturerName}</p>
                <span class="status status-${item.status}">${item.statusLabel}</span>
              </div>
              <h3><a href="${item.detailPage}" tabindex="-1">${item.name}</a></h3>
              <p class="product-summary">${item.summary}</p>
              <div class="feature-list">
                ${featureLabels.map((label) => `<span>${label}</span>`).join('')}
              </div>
              <div class="meta product-condition-meta">
                <span class="tag">${item.priceLabel}</span>
                <span class="tag">${item.leadTimeLabel}</span>
              </div>
              <p class="use-labels">${useLabels.join('・')}</p>
              ${note}
              <div class="product-card-actions">
                <a class="product-link" href="${item.detailPage}" aria-label="${item.name}の製品詳細を見る">詳細を見る${item.inquirySection ? '' : ' →'}</a>
                ${item.inquirySection === 'contact-product'
                  ? `<a class="product-consult-link" href="${item.detailPage}#contact-product">見積もり・導入相談</a>`
                  : `<a class="product-consult-link" href="contact.html?product=${encodeURIComponent(item.name)}">研究用途を相談</a>`}

              </div>
            </div>
          </article>
        `;
      }).join('');

      initialiseProductFilter(root);
    } catch (error) {
      console.error('製品情報の読み込みに失敗しました。', error);
      if (!root.querySelector('.research-product-card')) {
        root.innerHTML = '<p>製品情報を読み込めませんでした。</p>';
      }
    }
  });

  function initialiseProductFilter(productRoot) {
    const filterButtons = [...document.querySelectorAll('[data-product-filter]')];
    if (!filterButtons.length || productRoot.dataset.filterReady === 'true') return;
    productRoot.dataset.filterReady = 'true';

    const query = new URLSearchParams(window.location.search);
    let maker = query.get('maker') || 'all';
    const filters = filterButtons[0].closest('.product-filter');
    const empty = document.createElement('div');
    empty.className = 'catalog-no-results';
    empty.hidden = true;
    empty.innerHTML = '<p role="status">条件に合う製品が見つかりません。メーカーやカテゴリを変えてお試しください。</p>'
      + '<button type="button" class="filter-button" data-reset-catalog>条件をすべて解除</button> '
      + '<a href="contact.html?service=multi-brand-comparison">製品を指定せずに相談する</a>';
    const makers = document.createElement('a');
    makers.href = 'manufacturers.html';
    makers.textContent = 'メーカーから探す';
    filters?.after(makers, empty);
    const requestedFilter = query.get('filter') || 'all';
    const availableFilters = filterButtons.map((button) => button.dataset.productFilter);
    const initialFilter = availableFilters.includes(requestedFilter) ? requestedFilter : 'all';

    const applyFilter = (selectedGroup, shouldTrack = false) => {
      filterButtons.forEach((button) => {
        button.classList.toggle('is-active', button.dataset.productFilter === selectedGroup);
        button.setAttribute('aria-pressed', String(button.dataset.productFilter === selectedGroup));
      });

      productRoot.querySelectorAll('[data-product-groups]').forEach((card) => {
        const groups = card.dataset.productGroups.split(' ');
        const groupMatch = selectedGroup === 'all' || groups.includes(selectedGroup);
        const makerMatch = maker === 'all' || card.dataset.productMaker === maker;
        card.hidden = !(groupMatch && makerMatch);
      });

      const url = new URL(window.location.href);
      const count = productRoot.querySelectorAll('[data-product-groups]:not([hidden])').length;
      empty.hidden = count !== 0;
      const summary = document.querySelector('.product-list-summary strong');
      if (summary) summary.textContent = count + '製品を比較';
      if (maker === 'all') url.searchParams.delete('maker');
      if (selectedGroup === 'all') url.searchParams.delete('filter');
      else url.searchParams.set('filter', selectedGroup);
      window.history.replaceState({}, '', url);

      if (shouldTrack) {
        trackEvent('product_filter', { filter_name: selectedGroup, maker_filter: maker });
      }
    };

    filterButtons.forEach((button) => {
      button.addEventListener('click', () => applyFilter(button.dataset.productFilter, true));
    });

    empty.querySelector('button').addEventListener('click', () => {
      maker = 'all';
      applyFilter('all', true);
      filterButtons.find(button => button.dataset.productFilter === 'all')?.focus();
    });
    applyFilter(initialFilter);
  }

  // ------------------------------------------------------------
  // 資料・SDKセンター
  // ------------------------------------------------------------
  const staticResources = document.querySelector('[data-resource-static-list]');
  if (staticResources) {
    document.querySelector('[data-resource-filter-form]')?.addEventListener('submit', event => {
      const filters = new FormData(event.currentTarget);
      trackEvent('resource_search', {
        maker_filter: String(filters.get('maker')),
        product_filter: String(filters.get('product')),
        type_filter: String(filters.get('type')),
      });
    });
    document.querySelectorAll('[data-resource-shortcut]').forEach(button => {
      button.addEventListener('click', () => trackEvent('resource_shortcut', { resource_type: button.dataset.resourceShortcut }));
    });
  }
  document.querySelectorAll('[data-resource-list]').forEach(async (root) => {
    // The built catalog already passed the distribution check. Do not
    // replace it with a second client render if the filter is unavailable.
    if (root.hasAttribute('data-prerendered-resources')) return;

    try {
      const response = await fetch(root.dataset.source || 'data/resources.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();
      const resources = (data.resources || []).map(item => ({
        ...item, url: item.distribution === 'public-link' ? item.url : null
      }));
      const form = document.querySelector('[data-resource-filter-form]');
      const count = document.querySelector('[data-resource-count]');
      const empty = document.querySelector('[data-resource-empty]');

      const render = (conditions = {}) => {
        const maker = conditions.maker || 'all';
        const product = conditions.product || 'all';
        const type = conditions.type || 'all';
        const keyword = (conditions.keyword || '').trim().toLowerCase();

        const filtered = resources.filter((item) => {
          const makerMatch = maker === 'all' || item.makerId === maker;
          const productMatch = product === 'all' || item.productGroups.includes(product);
          const typeMatch = type === 'github'
            ? isOfficialGitHubResource(item)
            : type === 'all' || item.types.includes(type);
          const searchableText = [item.title, item.description, item.makerName, item.language, item.sourceLabel, ...(item.keywords || [])].join(' ').toLowerCase();
          const keywordMatch = !keyword || searchableText.includes(keyword);
          return makerMatch && productMatch && typeMatch && keywordMatch;
        });

        root.innerHTML = filtered.map(createResourceCard).join('');
        if (count) count.textContent = String(filtered.length);
        if (empty) empty.hidden = filtered.length !== 0;
      };

      const query = new URLSearchParams(window.location.search);
      const initialConditions = {
        maker: query.get('maker') || 'all',
        product: query.get('product') || 'all',
        type: query.get('type') || 'all',
        keyword: query.get('keyword') || '',
      };

      if (form) {
        Object.entries(initialConditions).forEach(([name, value]) => {
          const field = form.elements.namedItem(name);
          if (field && value) field.value = value;
        });
      }
      render(initialConditions);

      if (form) {
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const values = new FormData(form);
          const conditions = {
            maker: values.get('maker'),
            product: values.get('product'),
            type: values.get('type'),
            keyword: values.get('keyword'),
          };
          render(conditions);
          trackEvent('resource_search', {
            maker_filter: String(conditions.maker),
            product_filter: String(conditions.product),
            type_filter: String(conditions.type),
          });
        });

        form.addEventListener('reset', () => window.setTimeout(() => render(), 0));
      }

      document.querySelectorAll('[data-resource-shortcut]').forEach((button) => {
        button.addEventListener('click', () => {
          const selectedType = button.dataset.resourceShortcut;
          const typeSelect = form?.querySelector('[name="type"]');
          if (typeSelect) typeSelect.value = selectedType;
          render({ type: selectedType });
          trackEvent('resource_shortcut', { resource_type: selectedType });
          document.querySelector('#resource-search')?.scrollIntoView({ behavior: 'smooth' });
        });
      });
    } catch (error) {
      console.error('資料情報の読み込みに失敗しました。', error);
      root.innerHTML = '<p>資料情報を読み込めませんでした。</p>';
    }
  });

  function isOfficialGitHubResource(item) {
    if (item.sourceLabel !== '公式GitHub' || !item.url) return false;
    try {
      const url = new URL(item.url);
      return url.protocol === 'https:' && url.hostname === 'github.com';
    } catch {
      return false;
    }
  }

  function createResourceCard(item) {
    const typeLabels = item.types.map((type) => `<span>${resourceTypeLabel(type)}</span>`).join('');
    const action = item.url
      ? `<a class="resource-open-link" href="${item.url}" target="_blank" rel="noopener noreferrer">公式ページを開く ↗</a>`
      : '<span class="resource-link-pending">公開資料なし</span>';

    return `
      <article class="resource-card">
        <div class="resource-card-topline">
          <p class="resource-maker">${item.makerName}</p>
          <span class="resource-status ${item.reviewStatus}">${item.reviewLabel}</span>
        </div>
        <h3>${item.title}</h3>
        <p class="resource-description">${item.description}</p>
        <div class="resource-type-list">${typeLabels}</div>
        <dl class="resource-meta-list">
          <div><dt>出典</dt><dd>${item.sourceLabel}</dd></div>
          <div><dt>言語</dt><dd>${item.language}</dd></div>
          <div><dt>版</dt><dd>${item.url ? item.version || '公式ページで確認' : '記載なし'}</dd></div>
          <div><dt>配布範囲</dt><dd>${item.url ? '公式サイトで閲覧' : '配布なし'}</dd></div>
        </dl>
        <div class="resource-card-footer">${action}</div>
      </article>
    `;
  }

  function resourceTypeLabel(type) {
    const labels = {
      official: '公式入口', sdk: 'SDK', ros: 'ROS・ROS2', vla: 'VLA・学習',
      teleoperation: 'テレオペ', simulation: 'シミュレーション', dataset: 'データセット',
    };
    return labels[type] || type;
  }

  // ------------------------------------------------------------
  // 問い合わせフォーム
  // GitHub Pagesのため、入力内容からmailto文面を生成する。
  // 実際の送信完了は利用者のメールアプリ側で行う。
  // ------------------------------------------------------------
  const contactForm = document.querySelector('[data-contact-form]');

  if (contactForm) {
    const query = new URLSearchParams(window.location.search);
    const sourceFields = {
      source_page: document.referrer || window.location.href,
      source_product: query.get('product') || '',
      source_maker: query.get('maker') || '',
      source_service: query.get('service') || '',
      source_theme: query.get('theme') || '',
    };

    Object.entries(sourceFields).forEach(([name, value]) => {
      const field = contactForm.elements.namedItem(name);
      if (field) field.value = value;
    });

    const productField = contactForm.elements.namedItem('product');
    const categoryField = contactForm.elements.namedItem('category');
    if (productField && sourceFields.source_product) productField.value = sourceFields.source_product;
    if (productField && sourceFields.source_maker && !productField.value) productField.value = sourceFields.source_maker;

    const categoryMap = {
      poc: 'PoC設計',
      'university-procurement': '見積・大学購買',
      'vla-data-collection': 'VLA・模倣学習データ収集',
      'technical-review': 'SDK・ROS・開発環境',
      'multi-brand-comparison': '製品比較・選定',
    };
    const mappedCategory = categoryMap[sourceFields.source_service] || categoryMap[sourceFields.source_theme];
    if (categoryField && mappedCategory) categoryField.value = mappedCategory;

    let formStarted = false;
    contactForm.addEventListener('input', () => {
      if (formStarted) return;
      formStarted = true;
      trackEvent('form_start', { form_name: 'robotics_contact' });
    });

    contactForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const errorBox = contactForm.querySelector('[data-form-error]');
      const requiredFields = [...contactForm.querySelectorAll('[required]')];
      let firstInvalid = null;

      requiredFields.forEach((field) => {
        const invalid = field.type === 'checkbox' ? !field.checked : !field.value.trim();
        field.setAttribute('aria-invalid', String(invalid));
        if (invalid && !firstInvalid) firstInvalid = field;
      });

      const emailField = contactForm.elements.namedItem('email');
      if (emailField && emailField.value && !emailField.validity.valid) {
        emailField.setAttribute('aria-invalid', 'true');
        firstInvalid ||= emailField;
      }

      if (firstInvalid) {
        if (errorBox) {
          errorBox.hidden = false;
          errorBox.textContent = '必須項目とメールアドレスをご確認ください。';
        }
        firstInvalid.focus();
        trackEvent('form_error', { form_name: 'robotics_contact' });
        return;
      }

      if (errorBox) errorBox.hidden = true;
      const values = new FormData(contactForm);
      const subject = createMailSubject(values);
      const body = createMailBody(values);
      const mailtoUrl = `mailto:airobot@robotics.air-admin8.co.jp?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

      trackEvent('generate_lead', {
        form_name: 'robotics_contact',
        inquiry_category: String(values.get('category') || ''),
        source_product: String(values.get('source_product') || ''),
        source_maker: String(values.get('source_maker') || ''),
        source_service: String(values.get('source_service') || ''),
        source_theme: String(values.get('source_theme') || ''),
        submission_method: 'mailto_intent',
      });

      window.location.href = mailtoUrl;
    });
  }

  function createMailSubject(values) {
    const category = String(values.get('category') || '製品・導入相談');
    const organization = String(values.get('organization') || '');
    return `【AirAdmin8 Robotics相談】${category}｜${organization}`;
  }

  function createMailBody(values) {
    const lines = [
      'AirAdmin8 Robotics ご担当者様',
      '',
      '下記の内容で相談します。',
      '',
      `大学・会社名：${values.get('organization') || ''}`,
      `お名前：${values.get('name') || ''}`,
      `メールアドレス：${values.get('email') || ''}`,
      `電話番号：${values.get('phone') || '未記入'}`,
      `相談区分：${values.get('category') || ''}`,
      `検討中の製品・メーカー：${values.get('product') || '未定'}`,
      `予算感：${values.get('budget') || '未定'}`,
      `希望時期：${values.get('schedule') || '未定'}`,
      `SDK・開発環境：${values.get('development') || '未記入'}`,
      '',
      '【研究・業務用途】',
      values.get('use_case') || '',
      '',
      '【補足・確認したいこと】',
      values.get('message') || '未記入',
      '',
      '【流入情報】',
      `参照ページ：${values.get('source_page') || window.location.href}`,
      `製品：${values.get('source_product') || ''}`,
      `メーカー：${values.get('source_maker') || ''}`,
      `支援：${values.get('source_service') || ''}`,
      `用途：${values.get('source_theme') || ''}`,
    ];
    return lines.join('\n');
  }
})();

if (new URLSearchParams(location.search).get('compare') === 'unitree-g1-d,agibot-g2') {
  const panel = document.getElementById('research-pair');
  if (panel) { panel.hidden = false; panel.scrollIntoView(); }
}

// TOP V1.3 R3. Use the same paths that the catalog renders.
(() => {
  const home=document.querySelector('main.r3');
  if (!home) return;
  const tabs=[...home.querySelectorAll('.r-tabs button')];
  function choose(tab) {
    for(const t of tabs) {
      t.setAttribute('aria-pressed',String(t===tab));
      document.getElementById(t.getAttribute('aria-controls')).hidden=t!==tab;
    }
  }
  for(const t of tabs) t.onclick=()=>choose(t);
  choose(tabs[location.hash==='#cost-g1d'?1:0]);
  const modal=home.querySelector('.r-screen');
  const video=modal.querySelector('video');
  for(const button of home.querySelectorAll('[data-clip]')) {
    button.addEventListener('click',()=>{
      video.src='assets/img/products/unitree/go2/film/'+button.dataset.clip+'.mp4';
      video.muted=true;
      modal.querySelector('p').textContent=button.getAttribute('aria-label').replace('の動画を再生','')+'　／　Unitree Go2';
      modal.showModal();
      video.play().catch(()=>{ if(video.error) modal.querySelector('p').textContent='再生できませんでした。Go2 の製品ページからご確認ください。'; });
    });
  }
  modal.onclose=()=>{video.pause();video.removeAttribute('src');video.load()};
  const search=home.querySelector('#r-search'),results=home.querySelector('#r-results');
  const simplify=v=>v.normalize('NFKC').toLowerCase().replace(/(unitree|agibot|[\s‐ｰ–ー-])/g,'').replaceAll('plus','+');
  search.onsubmit=async e=>{
    e.preventDefault();
    const key=simplify(search.elements.model.value);
    const cards=Array.from(home.querySelectorAll('.home-product-grid article')).map(card=>({name:card.querySelector('h3').textContent,detailPage:card.querySelector('.product-link').getAttribute('href')}));
    let catalog=cards;
    if(!cards.some(x=>simplify(x.name)===key)){
      try{catalog=(await (await fetch('data/products.json')).json()).products.filter(x=>x.visibility==='public');}catch{}
    }
    const exact=catalog.find(x=>simplify(x.name)===key);
    if(exact){location.href=exact.detailPage;return;}
    const matches=catalog.filter(x=>key&&simplify(x.name).includes(key));
    results.hidden=false;
    results.replaceChildren(document.createTextNode(matches.length?'候補　':key?'該当する型番がありません。':'型番を入力してください。'));
    for(const row of [...matches,{name:'製品一覧に戻る',detailPage:'products.html'},{name:'担当者に相談する',detailPage:'contact.html'}]){
      const link=document.createElement('a');link.href=row.detailPage;link.textContent=row.name+' →';results.append(link);
    }
  };
  search.oninput=()=>{results.hidden=true};
})();
