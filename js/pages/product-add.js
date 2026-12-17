// ============================================
  // البحث الذكي عن المنتجات بالباركود
  // ✅ ProductGuru للمنتجات العامة
  // ✅ Open Food Facts v3 لجميع أنواع المنتجات
  // ✅ البحث في قواعد الغذاء والتجميل والحيوانات والمنتجات
  // ✅ Open Food Facts v2 كخطة احتياطية
  // ✅ دمج المعلومات من المصادر المختلفة
  // ✅ مهلة زمنية لكل مصدر حتى لا يتوقف البحث
  // ============================================

  async function handleScan(barcode) {
    const value = String(barcode || '').trim();
    if (!value) return;

    hideAlerts();

    scannedImageUrl = null;
    skuInput.value = value;
    qtyInput.value = '1';

    scannerHint.textContent = tr(
      'prod_add_searching',
      'جاري البحث عن المنتج في قواعد البيانات...'
    );

    // --------------------------------------------
    // 1. البحث أولاً في منتجات المؤسسة
    // --------------------------------------------

    try {
      let { data: localProduct } = await db
        .from('products')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('sku', value)
        .limit(1)
        .maybeSingle();

      if (!localProduct && hasBarcodeTable) {
        const { data: aliasRow } = await db
          .from('product_barcodes')
          .select('product_id')
          .eq('organization_id', organizationId)
          .eq('barcode', value)
          .limit(1)
          .maybeSingle();

        if (aliasRow?.product_id) {
          const { data: prod } = await db
            .from('products')
            .select('*')
            .eq('id', aliasRow.product_id)
            .single();

          if (prod) localProduct = prod;
        }
      }

      if (localProduct) {
        nameInput.value = localProduct.name || '';
        priceInput.value = Number(localProduct.price || 0).toFixed(2);
        categoryInput.value = localProduct.category || '';
        qtyInput.value = '1';
        skuInput.value = value;

        scannedImageUrl = localProduct.image_url || null;

        scannerHint.textContent = tr(
          'prod_add_local_found',
          'تم العثور على المنتج في مخزون مؤسستك'
        );

        return;
      }

    } catch (err) {
      console.warn('Local product search error:', err);
    }

    // --------------------------------------------
    // 2. أدوات مساعدة لجلب البيانات
    // --------------------------------------------

    const fetchJson = async (url, timeout = 9000) => {
      const controller = new AbortController();

      const timer = setTimeout(() => {
        controller.abort();
      }, timeout);

      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            'Accept': 'application/json'
          },
          signal: controller.signal,
          cache: 'no-store'
        });

        if (!response.ok) {
          throw new Error(
            'HTTP ' + response.status
          );
        }

        return await response.json();

      } finally {
        clearTimeout(timer);
      }
    };

    const cleanText = (value) => {
      if (typeof value === 'string') {
        return value.trim();
      }

      if (Array.isArray(value)) {
        return value
          .map(item => {
            if (typeof item === 'string') return item;
            return item?.name || item?.value || '';
          })
          .filter(Boolean)
          .join(', ');
      }

      if (value && typeof value === 'object') {
        return value.name || value.value || '';
      }

      return '';
    };

    const getProductName = (p) => {
      if (!p || typeof p !== 'object') return '';

      const lang = String(
        document.documentElement.lang ||
        document.documentElement.getAttribute('lang') ||
        'en'
      ).toLowerCase();

      let candidates = [];

      if (lang.startsWith('ar')) {
        candidates = [
          p.product_name_ar,
          p.product_name,
          p.product_name_en,
          p.name,
          p.title
        ];

      } else if (lang.startsWith('fr')) {
        candidates = [
          p.product_name_fr,
          p.product_name,
          p.product_name_en,
          p.name,
          p.title
        ];

      } else {
        candidates = [
          p.product_name_en,
          p.product_name,
          p.name,
          p.title,
          p.product_name_fr,
          p.product_name_ar
        ];
      }

      for (const candidate of candidates) {
        const result = cleanText(candidate);
        if (result) return result;
      }

      return '';
    };

    const getProductCategory = (p) => {
      if (!p || typeof p !== 'object') return '';

      const candidates = [
        p.category_name,
        p.category,
        p.categories,
        p.categories_tags
      ];

      for (const candidate of candidates) {
        const result = cleanText(candidate);

        if (result) {
          return result
            .split(',')
            .map(x => x.trim())
            .filter(Boolean)
            .pop() || result;
        }
      }

      return '';
    };

    const getProductImage = (p) => {
      if (!p || typeof p !== 'object') return '';

      const candidates = [
        p.image_url,
        p.image_front_url,
        p.image_front_small_url,
        p.image
      ];

      for (const candidate of candidates) {
        const result = cleanText(candidate);

        if (
          result &&
          /^https?:\/\//i.test(result)
        ) {
          return result;
        }
      }

      // بعض استجابات Open Food Facts تستخدم بنية images
      const frontImage =
        p.images?.front?.display?.en ||
        p.images?.front?.small?.en ||
        p.selected_images?.front?.display?.en ||
        p.selected_images?.front?.small?.en;

      if (
        typeof frontImage === 'string' &&
        /^https?:\/\//i.test(frontImage)
      ) {
        return frontImage;
      }

      return '';
    };

    // --------------------------------------------
    // 3. مصادر البحث الخارجية
    // --------------------------------------------

    const sources = [
      {
        name: 'ProductGuru',

        url:
          'https://myproduct.guru/lookup/' +
          encodeURIComponent(value) +
          '.json',

        extract: (json) => {
          if (!json || json.found === false) return null;

          const p = json.product || json;

          const name = getProductName(p);

          if (!name) return null;

          return {
            name,
            category: getProductCategory(p),
            image: getProductImage(p)
          };
        }
      },

      {
        name: 'Open Food Facts v3 - All Products',

        url:
          'https://world.openfoodfacts.org/api/v3/product/' +
          encodeURIComponent(value) +
          '.json?product_type=all&fields=product_name,product_name_ar,product_name_en,product_name_fr,brands,categories,categories_tags,image_url,image_front_url,image_front_small_url,images',

        extract: (json) => {
          if (!json || !json.product) return null;

          const p = json.product;
          const name = getProductName(p);

          if (!name) return null;

          return {
            name,
            category: getProductCategory(p),
            image: getProductImage(p)
          };
        }
      },

      {
        name: 'Open Food Facts v2 - Backup',

        url:
          'https://world.openfoodfacts.org/api/v2/product/' +
          encodeURIComponent(value) +
          '.json?fields=product_name,product_name_ar,product_name_en,product_name_fr,categories,image_url,image_front_url,image_front_small_url',

        extract: (json) => {
          if (!json || !json.product) return null;

          const p = json.product;
          const name = getProductName(p);

          if (!name) return null;

          return {
            name,
            category: getProductCategory(p),
            image: getProductImage(p)
          };
        }
      }
    ];

    // --------------------------------------------
    // 4. البحث في المصادر بالتوازي
    // فشل مصدر لا يمنع بقية المصادر
    // --------------------------------------------

    const results = await Promise.allSettled(
      sources.map(async (source) => {
        try {
          const json = await fetchJson(source.url);
          const product = source.extract(json);

          if (!product) {
            return {
              source: source.name,
              product: null
            };
          }

          return {
            source: source.name,
            product
          };

        } catch (error) {
          console.warn(
            source.name + ' error:',
            error
          );

          return {
            source: source.name,
            product: null
          };
        }
      })
    );

    // --------------------------------------------
    // 5. جمع النتائج المتاحة
    // --------------------------------------------

    const foundProducts = results
      .filter(result => result.status === 'fulfilled')
      .map(result => result.value)
      .filter(result => result.product);

    if (foundProducts.length > 0) {
      // نعطي الأولوية للمصدر الأول الذي وجد الاسم
      const bestProduct = foundProducts[0].product;

      nameInput.value = bestProduct.name;

      // إذا كانت الفئة غير موجودة في المصدر الأول،
      // نبحث عنها في بقية المصادر
      const categoryResult = foundProducts.find(
        result => result.product.category
      );

      if (categoryResult?.product.category) {
        categoryInput.value =
          categoryResult.product.category;
      }

      // إذا لم تتوفر الصورة في المصدر الأول،
      // نأخذها من مصدر آخر
      const imageResult = foundProducts.find(
        result => result.product.image
      );

      if (imageResult?.product.image) {
        scannedImageUrl = imageResult.product.image;
      }

      skuInput.value = value;
      qtyInput.value = '1';

      scannerHint.textContent =
        tr(
          'prod_add_product_found',
          'تم العثور على المنتج بنجاح'
        ) +
        ' (' +
        foundProducts.length +
        ')';

      console.log(
        'Barcode product found:',
        {
          barcode: value,
          results: foundProducts
        }
      );

      return;
    }

    // --------------------------------------------
    // 6. لم يتم العثور على المنتج
    // --------------------------------------------

    skuInput.value = value;

    scannerHint.textContent = tr(
      'prod_add_product_not_found',
      'لم يتم العثور على معلومات المنتج. يمكنك إدخال اسمه يدوياً.'
    );

    showErr(
      tr(
        'prod_add_product_not_found',
        'لم يتم العثور على المنتج في قواعد البيانات المتاحة. أدخل اسمه يدوياً.'
      )
    );

    console.warn(
      'Product not found in external databases:',
      value
    );
  }