// ================================================
// نظام توصيل الشنط - مع خرائط جوجل
// ================================================

// ================ إدارة الحالة ================
class AppState {
    constructor() {
        this.orders = JSON.parse(localStorage.getItem('bagOrders')) || [];
        this.currentViewId = null;
        this.currentEditId = null;
        this.currentDeleteId = null;
        this.currentFilter = 'all';
        this.searchTerm = '';
        this.isDarkTheme = localStorage.getItem('darkTheme') !== 'false';
        this.deliveryManLocation = {
            lat: 24.7136,  // خط عرض الرياض (افتراضي)
            lng: 46.6753   // خط طول الرياض (افتراضي)
        };
        this.googleMapsLoaded = false;
    }

    saveOrders() {
        localStorage.setItem('bagOrders', JSON.stringify(this.orders));
    }

    // إنشاء كود فريد للطلب
    generateOrderCode() {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        const timestamp = Date.now().toString(36).toUpperCase();
        const random = Array.from({ length: 4 }, () => chars.charAt(Math.floor(Math.random() * chars.length))).join('');
        return `ORD-${timestamp}-${random}`;
    }

    getFilteredOrders() {
        let filtered = [...this.orders];
        
        if (this.currentFilter !== 'all') {
            filtered = filtered.filter(order => order.status === this.currentFilter);
        }
        
        if (this.searchTerm) {
            const term = this.searchTerm.toLowerCase();
            filtered = filtered.filter(order => 
                order.clientName.toLowerCase().includes(term) || 
                order.address.toLowerCase().includes(term) ||
                order.orderCode.toLowerCase().includes(term)
            );
        }
        
        return filtered.reverse();
    }
}

const state = new AppState();

// ================ إدارة DOM ================
const DOM = {
    orderForm: document.getElementById('order-form'),
    ordersTableBody: document.getElementById('orders-list-body'),
    searchInput: document.getElementById('search-input'),
    searchBtn: document.getElementById('search-btn'),
    filterBtns: document.querySelectorAll('.filter-btn'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    detailsModal: document.getElementById('details-modal'),
    editModal: document.getElementById('edit-modal'),
    deleteModal: document.getElementById('delete-modal'),
    orderDetails: document.getElementById('order-details'),
    confirmDeleteBtn: document.getElementById('confirm-delete'),
    clearFormBtn: document.getElementById('clear-form'),
    orderCodeDisplay: document.getElementById('order-code-display'),
    exportExcelBtn: document.getElementById('export-excel-btn'),
    
    editClientName: document.getElementById('edit-client-name'),
    editBagType: document.getElementById('edit-bag-type'),
    editLocation: document.getElementById('edit-location'),
    editStatus: document.getElementById('edit-status-select'),
    editNotes: document.getElementById('edit-notes'),
    editLatitude: document.getElementById('edit-latitude'),
    editLongitude: document.getElementById('edit-longitude')
};

// ================ الأدوات المساعدة ================
const Utils = {
    formatDate(dateString) {
        return new Date(dateString).toLocaleDateString('ar-EG');
    },

    getStatusText(status) {
        const texts = {
            'pending': 'لم يتم التسليم',
            'delivered': 'تم التسليم',
            'not-found': 'لم نجدها في البيت'
        };
        return texts[status] || status;
    },

    showAlert(message, type = 'success') {
        const alert = document.createElement('div');
        alert.className = `alert alert-${type}`;
        alert.innerHTML = `<i class="fas fa-${type === 'success' ? 'check-circle' : 'exclamation-circle'}"></i> ${message}`;
        document.body.appendChild(alert);
        
        setTimeout(() => {
            alert.style.opacity = '0';
            setTimeout(() => alert.remove(), 300);
        }, 3000);
    },

    applyTheme() {
        if (state.isDarkTheme) {
            document.body.setAttribute('data-theme', 'dark');
            DOM.themeToggleBtn.innerHTML = '<i class="fas fa-sun"></i><span>الوضع النهاري</span>';
        } else {
            document.body.setAttribute('data-theme', 'light');
            DOM.themeToggleBtn.innerHTML = '<i class="fas fa-moon"></i><span>الوضع الليلي</span>';
        }
    },

    closeAllModals() {
        document.querySelectorAll('.modal').forEach(modal => {
            modal.style.display = 'none';
        });
    },

    copyToClipboard(text) {
        navigator.clipboard.writeText(text).then(() => {
            this.showAlert('تم نسخ الكود بنجاح');
        }).catch(() => {
            this.showAlert('فشل نسخ الكود', 'error');
        });
    },

    // حساب المسافة بين نقطتين (هافيرسين)
    calculateDistance(lat1, lon1, lat2, lon2) {
        if (!lat1 || !lon1 || !lat2 || !lon2) return Infinity;
        
        const R = 6371; // نصف قطر الأرض بالكيلومتر
        const dLat = this.deg2rad(lat2 - lat1);
        const dLon = this.deg2rad(lon2 - lon1);
        const a = 
            Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(this.deg2rad(lat1)) * Math.cos(this.deg2rad(lat2)) * 
            Math.sin(dLon/2) * Math.sin(dLon/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        return R * c;
    },

    deg2rad(deg) {
        return deg * (Math.PI/180);
    },

    // ترتيب العملاء حسب الأقرب إلى موقع معين
    sortOrdersByDistance(orders, currentLat, currentLng) {
        return orders.map(order => ({
            ...order,
            distance: this.calculateDistance(currentLat, currentLng, order.latitude, order.longitude)
        })).sort((a, b) => a.distance - b.distance);
    }
};

// ================ إدارة اختيار الموقع على خريطة جوجل ================
class GoogleLocationPicker {
    constructor() {
        this.map = null;
        this.marker = null;
        this.selectedLat = null;
        this.selectedLng = null;
        this.geocoder = null;
        this.autocompleteService = null;
        this.placesService = null;
        this.searchBox = null;
    }

    init() {
        // تهيئة الخريطة
        const mapOptions = {
            center: { lat: 24.7136, lng: 46.6753 },
            zoom: 12,
            mapTypeId: google.maps.MapTypeId.ROADMAP,
            mapTypeControl: true,
            streetViewControl: true,
            fullscreenControl: true,
            zoomControl: true,
            gestureHandling: 'greedy'
        };

        this.map = new google.maps.Map(document.getElementById('location-map-picker'), mapOptions);
        
        // تهيئة الخدمات
        this.geocoder = new google.maps.Geocoder();
        this.autocompleteService = new google.maps.places.AutocompleteService();
        this.placesService = new google.maps.places.PlacesService(this.map);

        // إضافة مستمع للنقر على الخريطة
        this.map.addListener('click', (e) => {
            this.setLocation(e.latLng.lat(), e.latLng.lng());
        });

        // محاولة الحصول على موقع المستخدم
        this.tryGetUserLocation();

        // تهيئة البحث
        this.initSearch();

        // إضافة زر الموقع الحالي
        document.getElementById('current-location-btn').addEventListener('click', () => {
            this.getCurrentLocation();
        });
    }

    tryGetUserLocation() {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude } = position.coords;
                    const userLocation = { lat: latitude, lng: longitude };
                    
                    this.map.setCenter(userLocation);
                    this.map.setZoom(14);
                    
                    // إضافة علامة للموقع الحالي
                    new google.maps.Marker({
                        position: userLocation,
                        map: this.map,
                        icon: {
                            path: google.maps.SymbolPath.CIRCLE,
                            scale: 10,
                            fillColor: '#10b981',
                            fillOpacity: 0.8,
                            strokeColor: '#ffffff',
                            strokeWeight: 2,
                        },
                        title: 'موقعك الحالي'
                    });

                    state.deliveryManLocation = { lat: latitude, lng: longitude };
                },
                () => {
                    console.log('لا يمكن الحصول على موقعك');
                }
            );
        }
    }

    getCurrentLocation() {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude } = position.coords;
                    this.map.setCenter({ lat: latitude, lng: longitude });
                    this.map.setZoom(16);
                    this.setLocation(latitude, longitude);
                    
                    // عكس الترميز للحصول على العنوان
                    this.reverseGeocode(latitude, longitude);
                },
                () => {
                    Utils.showAlert('لا يمكن الحصول على موقعك الحالي', 'error');
                }
            );
        } else {
            Utils.showAlert('المتصفح لا يدعم تحديد الموقع', 'error');
        }
    }

    setLocation(lat, lng) {
        // إزالة العلامة القديمة إذا وجدت
        if (this.marker) {
            this.marker.setMap(null);
        }

        // إنشاء علامة جديدة
        this.marker = new google.maps.Marker({
            position: { lat, lng },
            map: this.map,
            draggable: true,
            animation: google.maps.Animation.DROP,
            icon: {
                url: 'https://maps.google.com/mapfiles/ms/icons/red-dot.png',
                scaledSize: new google.maps.Size(40, 40)
            },
            title: 'موقع العميل'
        });

        // تحديث الإحداثيات
        this.selectedLat = lat;
        this.selectedLng = lng;

        // عرض الإحداثيات
        document.getElementById('selected-lat').innerHTML = `خط العرض: ${lat.toFixed(6)}`;
        document.getElementById('selected-lng').innerHTML = `خط الطول: ${lng.toFixed(6)}`;

        // إضافة مستمع لتحريك العلامة
        this.marker.addListener('dragend', () => {
            const position = this.marker.getPosition();
            this.selectedLat = position.lat();
            this.selectedLng = position.lng();
            
            document.getElementById('selected-lat').innerHTML = `خط العرض: ${this.selectedLat.toFixed(6)}`;
            document.getElementById('selected-lng').innerHTML = `خط الطول: ${this.selectedLng.toFixed(6)}`;
            
            this.reverseGeocode(this.selectedLat, this.selectedLng);
        });

        // الحصول على العنوان من الإحداثيات
        this.reverseGeocode(lat, lng);
        
        // تحريك الخريطة إلى الموقع
        this.map.panTo({ lat, lng });
        this.map.setZoom(16);
    }

    reverseGeocode(lat, lng) {
        this.geocoder.geocode({ location: { lat, lng } }, (results, status) => {
            if (status === 'OK' && results[0]) {
                const addressInput = document.getElementById('location');
                if (!addressInput.value) {
                    addressInput.value = results[0].formatted_address;
                }
            }
        });
    }

    initSearch() {
        const searchBtn = document.getElementById('search-location-btn');
        const addressSearch = document.getElementById('address-search');
        const addressInput = document.getElementById('address-input');
        const performSearch = document.getElementById('perform-search-btn');
        const clearBtn = document.getElementById('clear-location-btn');

        searchBtn.addEventListener('click', () => {
            addressSearch.style.display = addressSearch.style.display === 'none' ? 'block' : 'none';
            if (addressSearch.style.display === 'block') {
                setTimeout(() => addressInput.focus(), 100);
            }
        });

        performSearch.addEventListener('click', () => {
            const query = addressInput.value.trim();
            if (query) {
                this.searchAddress(query);
            }
        });

        addressInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const query = addressInput.value.trim();
                if (query) {
                    this.searchAddress(query);
                }
            }
        });

        clearBtn.addEventListener('click', () => {
            if (this.marker) {
                this.marker.setMap(null);
                this.marker = null;
            }
            this.selectedLat = null;
            this.selectedLng = null;
            document.getElementById('selected-lat').innerHTML = '';
            document.getElementById('selected-lng').innerHTML = '';
        });
    }

    searchAddress(query) {
        // استخدام Google Places Autocomplete
        this.autocompleteService.getPlacePredictions(
            { 
                input: query,
                language: 'ar',
                types: ['address']
            },
            (predictions, status) => {
                const searchResults = document.getElementById('search-results');
                
                if (status !== 'OK' || !predictions) {
                    searchResults.innerHTML = '<div class="search-result-item">لا توجد نتائج</div>';
                    return;
                }

                searchResults.innerHTML = predictions.map(prediction => `
                    <div class="search-result-item" onclick="googleLocationPicker.selectPlace('${prediction.place_id}')">
                        <i class="fas fa-map-pin"></i>
                        <span>${prediction.description}</span>
                    </div>
                `).join('');
            }
        );
    }

    selectPlace(placeId) {
        this.placesService.getDetails({ placeId }, (place, status) => {
            if (status === 'OK' && place.geometry) {
                const lat = place.geometry.location.lat();
                const lng = place.geometry.location.lng();
                
                this.setLocation(lat, lng);
                document.getElementById('location').value = place.formatted_address;
                document.getElementById('search-results').innerHTML = '';
                document.getElementById('address-search').style.display = 'none';
            }
        });
    }

    getSelectedLocation() {
        return {
            latitude: this.selectedLat,
            longitude: this.selectedLng
        };
    }
}

// إنشاء كائن عام للـ GoogleLocationPicker
const googleLocationPicker = new GoogleLocationPicker();

// ================ إدارة الطلبات ================
const OrderManager = {
    saveOrder(e) {
        e.preventDefault();
        
        const clientName = document.getElementById('client-name').value.trim();
        const bagType = document.getElementById('bag-type').value;
        const address = document.getElementById('location').value.trim();
        const status = document.getElementById('status-select').value;
        const notes = document.getElementById('notes').value.trim();
        
        const selectedLoc = googleLocationPicker.getSelectedLocation();
        let latitude = selectedLoc.latitude;
        let longitude = selectedLoc.longitude;
        
        if (!clientName || !bagType || !address) {
            Utils.showAlert('يرجى ملء جميع الحقول المطلوبة', 'error');
            return;
        }
        
        if (!latitude || !longitude) {
            if (!confirm('لم يتم تحديد موقع على الخريطة. هل تريد المتابعة بدون إحداثيات؟')) {
                return;
            }
        }
        
        const order = {
            id: Date.now(),
            orderCode: state.generateOrderCode(),
            clientName,
            bagType,
            address,
            latitude,
            longitude,
            status,
            notes,
            createdAt: new Date().toISOString(),
            deliveryDate: null
        };
        
        state.orders.push(order);
        state.saveOrders();
        this.loadOrders();
        this.updateMapStats();
        
        document.getElementById('order-form').reset();
        document.getElementById('selected-lat').innerHTML = '';
        document.getElementById('selected-lng').innerHTML = '';
        if (googleLocationPicker.marker) {
            googleLocationPicker.marker.setMap(null);
            googleLocationPicker.marker = null;
        }
        
        Utils.showAlert(`تم إضافة الطلب بنجاح - الكود: ${order.orderCode}`);
    },

    loadOrders() {
        const filteredOrders = state.getFilteredOrders();
        
        DOM.ordersTableBody.innerHTML = '';
        
        if (filteredOrders.length === 0) {
            DOM.ordersTableBody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align: center; padding: 40px;">
                        <i class="fas fa-box-open" style="font-size: 3rem; opacity: 0.5;"></i>
                        <p style="margin-top: 15px;">لا توجد طلبات</p>
                    </td>
                </tr>
            `;
        } else {
            filteredOrders.forEach((order, index) => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${index + 1}</td>
                    <td><span class="order-code-badge">${order.orderCode}</span></td>
                    <td><strong>${order.clientName}</strong></td>
                    <td>${order.bagType}</td>
                    <td>${order.address.substring(0, 30)}${order.address.length > 30 ? '...' : ''}</td>
                    <td><span class="status ${order.status}">${Utils.getStatusText(order.status)}</span></td>
                    <td>
                        <div class="actions">
                            <button class="action-btn view-btn" onclick="OrderManager.viewOrder(${order.id})" title="عرض التفاصيل">
                                <i class="fas fa-eye"></i>
                            </button>
                            <button class="action-btn map-btn" onclick="OrderManager.openGoogleMapsDirections(${order.id})" title="فتح في قوقل ماب">
                                <i class="fab fa-google"></i>
                            </button>
                            <button class="action-btn edit-btn" onclick="OrderManager.openEditModal(${order.id})" title="تعديل">
                                <i class="fas fa-edit"></i>
                            </button>
                            <button class="action-btn print-btn" onclick="OrderManager.printReceipt(${order.id})" title="طباعة وصل">
                                <i class="fas fa-print"></i>
                            </button>
                            <button class="action-btn delete-btn" onclick="OrderManager.openDeleteModal(${order.id})" title="حذف">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                `;
                DOM.ordersTableBody.appendChild(row);
            });
        }
        
        this.updateMapStats();
    },

    updateMapStats() {
        const ordersWithLocation = state.orders.filter(o => o.latitude && o.longitude);
        const pendingWithLocation = ordersWithLocation.filter(o => o.status === 'pending');
        const deliveredWithLocation = ordersWithLocation.filter(o => o.status === 'delivered');
        const notFoundWithLocation = ordersWithLocation.filter(o => o.status === 'not-found');
        
        const allBtn = document.getElementById('map-all-btn');
        const pendingBtn = document.getElementById('map-pending-btn');
        const deliveredBtn = document.getElementById('map-delivered-btn');
        const notFoundBtn = document.getElementById('map-notfound-btn');
        
        if (allBtn) {
            allBtn.innerHTML = `<i class="fas fa-map-marked-alt"></i> الكل + ذكي (${ordersWithLocation.length})`;
        }
        if (pendingBtn) {
            pendingBtn.innerHTML = `<i class="fas fa-clock"></i> المتبقي + ذكي (${pendingWithLocation.length})`;
        }
        if (deliveredBtn) {
            deliveredBtn.innerHTML = `<i class="fas fa-check-circle"></i> المُسَلَّم + ذكي (${deliveredWithLocation.length})`;
        }
        if (notFoundBtn) {
            notFoundBtn.innerHTML = `<i class="fas fa-question-circle"></i> لم نجدها + ذكي (${notFoundWithLocation.length})`;
        }
    },

    // فتح قوقل ماب مع الاتجاهات لعميل واحد
    openGoogleMapsDirections(orderId) {
        const order = state.orders.find(o => o.id === orderId);
        if (!order) return;
        
        if (!order.latitude || !order.longitude) {
            Utils.showAlert('هذا الطلب لا يحتوي على إحداثيات موقع', 'error');
            return;
        }
        
        const url = `https://www.google.com/maps/dir/${state.deliveryManLocation.lat},${state.deliveryManLocation.lng}/${order.latitude},${order.longitude}`;
        window.open(url, '_blank');
    },

    viewOrder(orderId) {
        const order = state.orders.find(o => o.id === orderId);
        if (!order) return;
        
        state.currentViewId = orderId;
        
        DOM.orderCodeDisplay.textContent = order.orderCode;
        
        let locationHtml = '';
        if (order.latitude && order.longitude) {
            locationHtml = `
                <div class="detail-row">
                    <span class="detail-label">خط العرض:</span>
                    <span class="detail-value">${order.latitude.toFixed(6)}</span>
                </div>
                <div class="detail-row">
                    <span class="detail-label">خط الطول:</span>
                    <span class="detail-value">${order.longitude.toFixed(6)}</span>
                </div>
                <button class="google-maps-link" onclick="OrderManager.openGoogleMapsDirections(${order.id})">
                    <i class="fab fa-google"></i>
                    فتح الاتجاهات في قوقل ماب
                </button>
                <button class="google-maps-link secondary" onclick="OrderManager.openGoogleMapsStreetView(${order.id})" style="margin-top: 10px;">
                    <i class="fas fa-street-view"></i>
                    عرض الشارع (Street View)
                </button>
            `;
        } else {
            locationHtml = '<p style="color: var(--text-muted);">لا يوجد موقع محدد لهذا الطلب</p>';
        }
        
        DOM.orderDetails.innerHTML = `
            <div class="detail-card">
                <h3><i class="fas fa-user"></i> معلومات الشخص</h3>
                <div class="detail-row">
                    <span class="detail-label">الاسم:</span>
                    <span class="detail-value">${order.clientName}</span>
                </div>
                <div class="detail-row">
                    <span class="detail-label">نوع الشنطة:</span>
                    <span class="detail-value">${order.bagType}</span>
                </div>
                <div class="detail-row">
                    <span class="detail-label">العنوان:</span>
                    <span class="detail-value">${order.address}</span>
                </div>
            </div>
            
            <div class="detail-card">
                <h3><i class="fas fa-map-marker-alt"></i> الموقع الجغرافي</h3>
                ${locationHtml}
            </div>
            
            <div class="detail-card">
                <h3><i class="fas fa-clipboard-list"></i> معلومات إضافية</h3>
                <div class="detail-row">
                    <span class="detail-label">الحالة:</span>
                    <span class="detail-value"><span class="status ${order.status}">${Utils.getStatusText(order.status)}</span></span>
                </div>
                <div class="detail-row">
                    <span class="detail-label">تاريخ الإضافة:</span>
                    <span class="detail-value">${Utils.formatDate(order.createdAt)}</span>
                </div>
                ${order.notes ? `
                    <div class="detail-row">
                        <span class="detail-label">ملاحظات:</span>
                        <span class="detail-value">${order.notes}</span>
                    </div>
                ` : ''}
            </div>
        `;
        
        DOM.detailsModal.style.display = 'flex';
    },

    openGoogleMapsStreetView(orderId) {
        const order = state.orders.find(o => o.id === orderId);
        if (!order || !order.latitude || !order.longitude) return;
        
        const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${order.latitude},${order.longitude}`;
        window.open(url, '_blank');
    },

    openEditModal(orderId) {
        const order = state.orders.find(o => o.id === orderId);
        if (!order) return;
        
        state.currentEditId = orderId;
        
        DOM.editClientName.value = order.clientName;
        DOM.editBagType.value = order.bagType;
        DOM.editLocation.value = order.address;
        DOM.editStatus.value = order.status;
        DOM.editNotes.value = order.notes || '';
        DOM.editLatitude.value = order.latitude || '';
        DOM.editLongitude.value = order.longitude || '';
        
        DOM.editModal.style.display = 'flex';
    },

    saveEdit() {
        const orderId = state.currentEditId;
        const index = state.orders.findIndex(o => o.id === orderId);
        
        if (index === -1) return;
        
        const updatedOrder = {
            ...state.orders[index],
            clientName: DOM.editClientName.value.trim(),
            bagType: DOM.editBagType.value,
            address: DOM.editLocation.value.trim(),
            status: DOM.editStatus.value,
            notes: DOM.editNotes.value.trim(),
            latitude: DOM.editLatitude.value ? parseFloat(DOM.editLatitude.value) : null,
            longitude: DOM.editLongitude.value ? parseFloat(DOM.editLongitude.value) : null
        };
        
        if (!updatedOrder.clientName || !updatedOrder.bagType || !updatedOrder.address) {
            Utils.showAlert('يرجى ملء جميع الحقول المطلوبة', 'error');
            return;
        }
        
        state.orders[index] = updatedOrder;
        state.saveOrders();
        this.loadOrders();
        this.updateMapStats();
        
        Utils.closeAllModals();
        Utils.showAlert('تم تعديل الطلب بنجاح');
    },

    printReceipt(orderId) {
        const order = state.orders.find(o => o.id === orderId);
        if (!order) return;
        
        const printWindow = window.open('', '_blank', 'width=400,height=600');
        
        printWindow.document.write(`
            <!DOCTYPE html>
            <html dir="rtl" lang="ar">
            <head>
                <meta charset="UTF-8">
                <title>وصل توصيل - ${order.orderCode}</title>
                <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;700;900&display=swap" rel="stylesheet">
                <style>
                    * { margin: 0; padding: 0; box-sizing: border-box; font-family: 'Tajawal', sans-serif; }
                    body { 
                        background: #f5f5f5; 
                        min-height: 100vh;
                        display: flex;
                        justify-content: center;
                        align-items: center;
                        padding: 20px;
                    }
                    .receipt {
                        max-width: 380px;
                        width: 100%;
                        background: white;
                        border-radius: 20px;
                        padding: 25px;
                        box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                    }
                    .header {
                        text-align: center;
                        margin-bottom: 20px;
                        padding-bottom: 15px;
                        border-bottom: 2px dashed #6366f1;
                    }
                    .header h1 {
                        font-size: 1.8rem;
                        color: #6366f1;
                        margin-bottom: 5px;
                    }
                    .code {
                        background: #f3f4f6;
                        padding: 10px;
                        border-radius: 10px;
                        font-family: monospace;
                        font-size: 1.3rem;
                        text-align: center;
                        margin: 15px 0;
                        direction: ltr;
                        letter-spacing: 2px;
                    }
                    .row {
                        display: flex;
                        justify-content: space-between;
                        padding: 8px 0;
                        border-bottom: 1px dotted #ddd;
                    }
                    .label {
                        font-weight: 600;
                        color: #4b5563;
                    }
                    .value {
                        font-weight: 700;
                        color: #1f2937;
                    }
                    .status {
                        display: inline-block;
                        padding: 5px 15px;
                        border-radius: 20px;
                        font-size: 0.9rem;
                        font-weight: 700;
                        background: ${order.status === 'pending' ? '#f59e0b' : order.status === 'delivered' ? '#10b981' : '#ef4444'};
                        color: white;
                    }
                    .footer {
                        text-align: center;
                        margin-top: 20px;
                        padding-top: 15px;
                        border-top: 2px dashed #6366f1;
                        color: #6b7280;
                        font-size: 0.9rem;
                    }
                    .date {
                        text-align: left;
                        direction: ltr;
                        margin-top: 10px;
                        font-size: 0.9rem;
                        color: #9ca3af;
                    }
                </style>
            </head>
            <body>
                <div class="receipt">
                    <div class="header">
                        <h1>وصل توصيل</h1>
                        <p>نظام توصيل الشنط</p>
                    </div>
                    
                    <div class="code">
                        ${order.orderCode}
                    </div>
                    
                    <div class="row">
                        <span class="label">اسم الشخص:</span>
                        <span class="value">${order.clientName}</span>
                    </div>
                    
                    <div class="row">
                        <span class="label">نوع الشنطة:</span>
                        <span class="value">${order.bagType}</span>
                    </div>
                    
                    <div class="row">
                        <span class="label">العنوان:</span>
                        <span class="value">${order.address}</span>
                    </div>
                    
                    <div class="row">
                        <span class="label">الحالة:</span>
                        <span class="value"><span class="status">${Utils.getStatusText(order.status)}</span></span>
                    </div>
                    
                    ${order.notes ? `
                    <div class="row">
                        <span class="label">ملاحظات:</span>
                        <span class="value">${order.notes}</span>
                    </div>
                    ` : ''}
                    
                    <div class="row">
                        <span class="label">تاريخ الإضافة:</span>
                        <span class="value">${Utils.formatDate(order.createdAt)}</span>
                    </div>
                    
                    ${order.latitude && order.longitude ? `
                    <div style="margin-top: 15px; padding: 10px; background: #f9fafb; border-radius: 10px;">
                        <div class="row" style="border: none;">
                            <span class="label">خط العرض:</span>
                            <span class="value" style="direction: ltr;">${order.latitude.toFixed(6)}</span>
                        </div>
                        <div class="row" style="border: none;">
                            <span class="label">خط الطول:</span>
                            <span class="value" style="direction: ltr;">${order.longitude.toFixed(6)}</span>
                        </div>
                    </div>
                    ` : ''}
                    
                    <div class="date">
                        ${new Date().toLocaleString('ar-EG')}
                    </div>
                    
                    <div class="footer">
                        <p>شكراً لتعاملكم معنا</p>
                        <p style="margin-top: 5px; font-size: 0.8rem;">تصميم المهندس: سيف محمد عبد الحافظ - 2026</p>
                    </div>
                </div>
                
                <script>
                    window.onload = () => setTimeout(() => window.print(), 500);
                <\/script>
            </body>
            </html>
        `);
        
        printWindow.document.close();
    },

    copyOrderCode() {
        const code = DOM.orderCodeDisplay.textContent;
        Utils.copyToClipboard(code);
    },

    openDeleteModal(orderId) {
        state.currentDeleteId = orderId;
        DOM.deleteModal.style.display = 'flex';
    },

    deleteOrder() {
        state.orders = state.orders.filter(o => o.id !== state.currentDeleteId);
        state.saveOrders();
        this.loadOrders();
        this.updateMapStats();
        Utils.closeAllModals();
        Utils.showAlert('تم حذف الطلب بنجاح');
    },

    // عرض الخريطة الذكية (هذه الدالة تحتاج لتعديل لاستخدام Google Maps API)
    showSmartMap(status) {
        // هذه الدالة تحتاج إلى إعادة كتابة لاستخدام Google Maps API
        // يمكنك فتح نافذة جديدة وعرض خريطة جوجل مع المسارات
        Utils.showAlert('جاري تطوير هذه الميزة مع خرائط جوجل...', 'info');
    }
};

// ================ تصدير Excel ================
const ExportManager = {
    exportToExcel() {
        if (state.orders.length === 0) {
            Utils.showAlert('لا توجد بيانات للتصدير', 'error');
            return;
        }
        
        try {
            const data = [
                ['تقرير الطلبات'],
                [`تاريخ التصدير: ${new Date().toLocaleDateString('ar-EG')}`],
                [],
                ['كود الطلب', 'اسم الشخص', 'نوع الشنطة', 'العنوان', 'الحالة', 'تاريخ الإضافة', 'ملاحظات', 'خط العرض', 'خط الطول']
            ];
            
            state.orders.forEach(order => {
                data.push([
                    order.orderCode,
                    order.clientName,
                    order.bagType,
                    order.address,
                    Utils.getStatusText(order.status),
                    Utils.formatDate(order.createdAt),
                    order.notes || '',
                    order.latitude || '',
                    order.longitude || ''
                ]);
            });
            
            data.push([]);
            data.push(['ملخص إحصائي']);
            data.push(['إجمالي الطلبات:', state.orders.length]);
            data.push(['طلبات لم تسلم:', state.orders.filter(o => o.status === 'pending').length]);
            data.push(['طلبات تم تسليمها:', state.orders.filter(o => o.status === 'delivered').length]);
            data.push(['طلبات لم نجدها:', state.orders.filter(o => o.status === 'not-found').length]);
            
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(data);
            
            ws['!cols'] = [
                { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 40 },
                { wch: 15 }, { wch: 15 }, { wch: 30 }, { wch: 15 }, { wch: 15 }
            ];
            
            XLSX.utils.book_append_sheet(wb, ws, 'الطلبات');
            
            const fileName = `تقرير_الطلبات_${new Date().toISOString().split('T')[0]}.xlsx`;
            XLSX.writeFile(wb, fileName);
            
            Utils.showAlert('تم تصدير الملف بنجاح');
        } catch (error) {
            console.error('خطأ في التصدير:', error);
            Utils.showAlert('حدث خطأ في تصدير الملف', 'error');
        }
    }
};

// ================ التهيئة ================
function initialize() {
    Utils.applyTheme();
    OrderManager.loadOrders();
    
    // تهيئة خريطة جوجل بعد تحميل الصفحة
    setTimeout(() => {
        if (typeof google !== 'undefined') {
            googleLocationPicker.init();
        } else {
            console.error('Google Maps API لم يتم تحميلها');
            Utils.showAlert('خطأ في تحميل خرائط جوجل', 'error');
        }
    }, 1000);
    
    DOM.orderForm.addEventListener('submit', (e) => OrderManager.saveOrder(e));
    
    DOM.searchBtn.addEventListener('click', () => {
        state.searchTerm = DOM.searchInput.value.trim();
        OrderManager.loadOrders();
    });
    
    DOM.searchInput.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') {
            state.searchTerm = DOM.searchInput.value.trim();
            OrderManager.loadOrders();
        }
    });
    
    DOM.filterBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            DOM.filterBtns.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            state.currentFilter = this.dataset.filter;
            OrderManager.loadOrders();
        });
    });
    
    DOM.themeToggleBtn.addEventListener('click', () => {
        state.isDarkTheme = !state.isDarkTheme;
        localStorage.setItem('darkTheme', state.isDarkTheme);
        Utils.applyTheme();
    });
    
    DOM.clearFormBtn.addEventListener('click', () => {
        document.getElementById('order-form').reset();
        document.getElementById('selected-lat').innerHTML = '';
        document.getElementById('selected-lng').innerHTML = '';
        if (googleLocationPicker.marker) {
            googleLocationPicker.marker.setMap(null);
            googleLocationPicker.marker = null;
        }
    });
    
    DOM.confirmDeleteBtn.addEventListener('click', () => OrderManager.deleteOrder());
    DOM.exportExcelBtn.addEventListener('click', () => ExportManager.exportToExcel());
    
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.addEventListener('click', Utils.closeAllModals);
    });
    
    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) {
            Utils.closeAllModals();
        }
    });
}

document.addEventListener('DOMContentLoaded', initialize);

// تصدير الكائنات العامة
window.OrderManager = OrderManager;
window.googleLocationPicker = googleLocationPicker;