// Global State Tracker
let state = {
    users: [],
    currentUser: null,
    currentTab: 'browse',
    properties: [],
    selectedProperty: null,
    selectedReviewRating: 0
};

// Initialize Application on Load
document.addEventListener('DOMContentLoaded', () => {
    initApp();
    setupEventListeners();
});

// Fetch Users and Setup Session Switcher
async function initApp() {
    try {
        const res = await fetch('/api/users');
        if (!res.ok) throw new Error("Failed to load users");
        state.users = await res.json();
        
        // Populate user-selector dropdown
        const selector = document.getElementById('user-selector');
        selector.innerHTML = '';
        
        state.users.forEach(user => {
            const option = document.createElement('option');
            option.value = user.id;
            option.textContent = `${user.name} (${user.role === 'landlord' ? 'Landlord' : 'Tenant'})`;
            selector.appendChild(option);
        });

        // Default to first TENANT user for best first impression
        const firstTenant = state.users.find(u => u.role === 'tenant');
        const defaultUser = firstTenant || state.users[0];
        if (defaultUser) {
            selector.value = defaultUser.id;
            handleUserChange(defaultUser.id);
        }
        
        // Load Global Stats
        updateStats();

    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Event Listeners Configuration
function setupEventListeners() {
    // User Switcher
    document.getElementById('user-selector').addEventListener('change', (e) => {
        handleUserChange(e.target.value);
    });

    // Filters
    document.getElementById('apply-filters-btn').addEventListener('click', () => {
        loadProperties();
    });

    document.getElementById('clear-filters-btn').addEventListener('click', () => {
        document.getElementById('search-input').value = '';
        document.getElementById('filter-min-price').value = '';
        document.getElementById('filter-max-price').value = '';
        document.getElementById('filter-bedrooms').value = '';
        loadProperties();
    });

    // Realtime Booking Cost Calculation
    const startDateInput = document.getElementById('book-start-date');
    const endDateInput = document.getElementById('book-end-date');
    
    const calculateCost = () => {
        if (!state.selectedProperty || !startDateInput.value || !endDateInput.value) {
            document.getElementById('booking-summary').style.display = 'none';
            return;
        }
        const start = new Date(startDateInput.value);
        const end = new Date(endDateInput.value);
        
        if (end <= start) {
            document.getElementById('booking-summary').style.display = 'none';
            return;
        }

        // Calculate months (approximate days / 30)
        const diffTime = Math.abs(end - start);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const months = diffDays / 30.4;
        const total = Math.round(months * state.selectedProperty.price_per_month);

        document.getElementById('booking-total-price').textContent = `$${total.toLocaleString()}`;
        document.getElementById('booking-summary').style.display = 'flex';
        
        // Save computed total for submission
        state.selectedProperty.computedTotal = total;
    };

    startDateInput.addEventListener('change', calculateCost);
    endDateInput.addEventListener('change', calculateCost);

    // Confirm Booking
    document.getElementById('confirm-booking-btn').addEventListener('click', () => {
        handleConfirmBooking();
    });

    // --- City Localization Buttons ---
    document.getElementById('detect-city-btn').addEventListener('click', async () => {
        const btn = document.getElementById('detect-city-btn');
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Detecting...';
        btn.disabled = true;
        try {
            // Use free IP geolocation API (no key needed)
            const geoRes = await fetch('https://ipapi.co/json/');
            if (!geoRes.ok) throw new Error('Could not detect location');
            const geoData = await geoRes.json();
            const detectedCity = geoData.city;
            if (!detectedCity) throw new Error('City not found in location data');
            document.getElementById('custom-city-input').value = detectedCity;
            await applyCityListings(detectedCity);
        } catch (err) {
            showToast('Auto-detect failed. Please type your city manually.', 'error');
        } finally {
            btn.innerHTML = '<i class="fa-solid fa-location-arrow"></i> Detect City';
            btn.disabled = false;
        }
    });

    document.getElementById('set-city-btn').addEventListener('click', async () => {
        const city = document.getElementById('custom-city-input').value.trim();
        if (!city) {
            showToast('Please enter a city name first.', 'error');
            return;
        }
        await applyCityListings(city);
    });

    // Allow pressing Enter in city input
    document.getElementById('custom-city-input').addEventListener('keydown', async (e) => {
        if (e.key === 'Enter') {
            const city = e.target.value.trim();
            if (city) await applyCityListings(city);
        }
    });
}

// User Session Switching Logic
function handleUserChange(userId) {
    const selectedUser = state.users.find(u => u.id == userId);
    if (!selectedUser) return;
    
    state.currentUser = selectedUser;
    
    // Update Badge & UI Texts
    const roleBadge = document.getElementById('role-badge');
    const welcomeMsg = document.getElementById('welcome-message');
    const roleSubtitle = document.getElementById('role-subtitle');
    
    roleBadge.className = `role-badge ${selectedUser.role}`;
    roleBadge.textContent = `${selectedUser.role} View`;
    
    welcomeMsg.textContent = `Welcome back, ${selectedUser.name}!`;

    // Configure sidebar links visibility based on role
    const tenantBrowse = document.getElementById('nav-browse');
    const tenantBookings = document.getElementById('nav-bookings');
    const landlordListings = document.getElementById('nav-listings');
    const landlordRequests = document.getElementById('nav-requests');
    const landlordAddProp = document.getElementById('nav-add-property');

    if (selectedUser.role === 'tenant') {
        roleSubtitle.textContent = "Explore rental properties and manage your active reservations.";

        // Show Tenant Nav, Hide Landlord-only Nav
        tenantBrowse.style.display = 'flex';
        tenantBookings.style.display = 'flex';
        landlordListings.style.display = 'none';
        landlordRequests.style.display = 'none';
        landlordAddProp.style.display = 'none';

        // Switch to tenant search tab
        switchTab('browse');
    } else {
        roleSubtitle.textContent = "Manage your listings, approve reservations, and browse available homes.";

        // Landlords can ALSO browse — keep Browse Homes visible
        tenantBrowse.style.display = 'flex';
        tenantBookings.style.display = 'none';
        landlordListings.style.display = 'flex';
        landlordRequests.style.display = 'flex';
        landlordAddProp.style.display = 'flex';

        // Switch to landlord listings tab
        switchTab('listings');
    }

    // Refresh pending requests badge count for landlords
    if (selectedUser.role === 'landlord') {
        updateRequestsBadge();
    }
}

// Tab Switching Orchestration
function switchTab(tabName) {
    state.currentTab = tabName;
    
    // Toggle active classes in Sidebar
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    
    const activeNavItem = document.getElementById(`nav-${tabName}`);
    if (activeNavItem) activeNavItem.classList.add('active');

    // Toggle active tab panes
    document.querySelectorAll('.tab-pane').forEach(pane => {
        pane.classList.remove('active');
    });
    
    const activePane = document.getElementById(`tab-${tabName}`);
    if (activePane) activePane.classList.add('active');

    // Trigger data loading for selected tab
    if (tabName === 'browse') {
        loadProperties();
    } else if (tabName === 'bookings') {
        loadTenantBookings();
    } else if (tabName === 'listings') {
        loadLandlordListings();
    } else if (tabName === 'requests') {
        loadLandlordRequests();
    }
}

// --- CITY LOCALIZATION: Generate Listings for a City ---
async function applyCityListings(city) {
    const setBtn = document.getElementById('set-city-btn');
    setBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading...';
    setBtn.disabled = true;

    try {
        const res = await fetch('/api/setup-city-listings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ city })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load city listings');

        // Update banner to show the active city
        const bannerDesc = document.querySelector('.banner-desc');
        bannerDesc.innerHTML = `Showing available rentals in <span class="city-tag"><i class="fa-solid fa-location-dot"></i> ${city}</span>`;

        showToast(`Now showing live rentals in ${city}!`, 'success');

        // Reload properties grid with the new city's listings
        loadProperties();
        updateStats();

    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        setBtn.innerHTML = 'Set City';
        setBtn.disabled = false;
    }
}

// Update Header Statistics Indicators
async function updateStats() {
    try {
        // Fetch properties count
        const propRes = await fetch('/api/properties');
        const propertiesList = await propRes.json();
        document.getElementById('stat-total-properties').textContent = propertiesList.length;

        // Fetch bookings count (all active bookings)
        const bookRes = await fetch('/api/bookings');
        const bookingsList = await bookRes.json();
        const activeBookings = bookingsList.filter(b => b.status === 'Approved').length;
        document.getElementById('stat-total-bookings').textContent = activeBookings;

    } catch (err) {
        console.error("Failed to load statistics: ", err);
    }
}

// Update Landlord Pending Request Badge Count
async function updateRequestsBadge() {
    if (!state.currentUser || state.currentUser.role !== 'landlord') return;
    try {
        const res = await fetch(`/api/bookings?owner_id=${state.currentUser.id}`);
        const bookings = await res.json();
        const pendingCount = bookings.filter(b => b.status === 'Pending').length;
        
        const badge = document.getElementById('requests-badge');
        if (pendingCount > 0) {
            badge.textContent = pendingCount;
            badge.style.display = 'block';
        } else {
            badge.style.display = 'none';
        }
    } catch (err) {
        console.error("Requests badge error:", err);
    }
}

// --- PROPERTIES / BROWSE (Tenant View) ---
async function loadProperties() {
    const searchVal = document.getElementById('search-input').value;
    const minVal = document.getElementById('filter-min-price').value;
    const maxVal = document.getElementById('filter-max-price').value;
    const bedVal = document.getElementById('filter-bedrooms').value;

    let url = `/api/properties?`;
    if (searchVal) url += `&search=${encodeURIComponent(searchVal)}`;
    if (minVal) url += `&min_price=${minVal}`;
    if (maxVal) url += `&max_price=${maxVal}`;
    if (bedVal) url += `&bedrooms=${bedVal}`;

    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("Failed to load properties");
        const props = await res.json();
        
        const grid = document.getElementById('properties-grid');
        grid.innerHTML = '';

        if (props.length === 0) {
            grid.innerHTML = `<div class="glass-card col-span-2 text-center" style="grid-column: 1/-1; padding: 3rem;">
                <i class="fa-solid fa-house-circle-exclamation" style="font-size: 3rem; color: var(--text-dim); margin-bottom: 1rem;"></i>
                <h3>No homes match your search.</h3>
                <p style="color: var(--text-muted); margin-top: 0.5rem;">Try adjusting filters or searching for another city.</p>
            </div>`;
            return;
        }

        props.forEach(prop => {
            const card = document.createElement('div');
            card.className = 'property-card';
            
            const price = prop.price_per_month.toLocaleString();
            const statusClass = prop.status === 'Available' ? 'status-available' : 'status-rented';

            card.innerHTML = `
                <div class="card-image-wrapper">
                    <img src="${prop.image_url}" alt="${prop.title}">
                    <span class="status-pill ${statusClass}">${prop.status}</span>
                    <span class="price-badge">$${price}/mo</span>
                </div>
                <div class="card-body">
                    <h3 class="property-title">${prop.title}</h3>
                    <p class="property-address"><i class="fa-solid fa-location-dot"></i> ${prop.address}, ${prop.city}</p>
                    <div class="property-specs">
                        <span><i class="fa-solid fa-bed"></i> ${prop.bedrooms} Beds</span>
                        <span><i class="fa-solid fa-bath"></i> ${prop.bathrooms} Baths</span>
                    </div>
                    <div class="card-footer">
                        <span style="font-size: 0.8rem; color: var(--text-dim)">Owner: ${prop.owner_name}</span>
                        <button class="btn btn-primary btn-sm" onclick="viewPropertyDetails(${prop.id})">
                            ${prop.status === 'Available' ? 'Book Stay' : 'View Details'}
                        </button>
                    </div>
                </div>
            `;
            grid.appendChild(card);
        });

    } catch (err) {
        showToast(err.message, 'error');
    }
}

// --- BOOKINGS (Tenant View) ---
async function loadTenantBookings() {
    if (!state.currentUser) return;
    try {
        const res = await fetch(`/api/bookings?tenant_id=${state.currentUser.id}`);
        if (!res.ok) throw new Error("Failed to load booking history");
        const bookings = await res.json();
        
        const tbody = document.getElementById('tenant-bookings-table-body');
        tbody.innerHTML = '';

        if (bookings.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 3rem; color: var(--text-muted);">
                <i class="fa-regular fa-calendar-times" style="font-size: 2.5rem; display: block; margin-bottom: 0.75rem; color: var(--text-dim);"></i>
                No reservation bookings found. Find a home and request booking!
            </td></tr>`;
            return;
        }

        bookings.forEach(b => {
            const tr = document.createElement('tr');
            const total = b.total_price.toLocaleString();
            const monthly = b.price_per_month.toLocaleString();
            
            tr.innerHTML = `
                <td>
                    <div class="table-prop-cell">
                        <img src="${b.property_image}" class="table-prop-thumb" alt="${b.property_title}">
                        <strong>${b.property_title}</strong>
                    </div>
                </td>
                <td>${b.property_address}</td>
                <td>
                    <div style="font-size: 0.85rem;">From: <strong>${b.start_date}</strong></div>
                    <div style="font-size: 0.85rem;">To: <strong>${b.end_date}</strong></div>
                </td>
                <td>$${monthly}/mo</td>
                <td><strong>$${total}</strong></td>
                <td>
                    <span class="status-badge ${b.status.toLowerCase()}">${b.status}</span>
                </td>
            `;
            tbody.appendChild(tr);
        });

    } catch (err) {
        showToast(err.message, 'error');
    }
}

// --- LANDLORD LISTINGS (Landlord View) ---
async function loadLandlordListings() {
    if (!state.currentUser) return;
    try {
        const res = await fetch(`/api/properties?owner_id=${state.currentUser.id}`);
        if (!res.ok) throw new Error("Failed to load listings");
        const listings = await res.json();

        const grid = document.getElementById('landlord-listings-grid');
        grid.innerHTML = '';

        if (listings.length === 0) {
            grid.innerHTML = `<div class="glass-card col-span-2 text-center" style="grid-column: 1/-1; padding: 4rem;">
                <i class="fa-solid fa-house-laptop" style="font-size: 3rem; color: var(--text-dim); margin-bottom: 1rem;"></i>
                <h3>You haven't listed any rentals yet.</h3>
                <button class="btn btn-primary" style="margin-top: 1rem;" onclick="switchTab('add-property')">List Your First Home</button>
            </div>`;
            return;
        }

        listings.forEach(prop => {
            const card = document.createElement('div');
            card.className = 'property-card';
            
            const price = prop.price_per_month.toLocaleString();
            const statusClass = prop.status === 'Available' ? 'status-available' : 'status-rented';

            card.innerHTML = `
                <div class="card-image-wrapper">
                    <img src="${prop.image_url}" alt="${prop.title}">
                    <span class="status-pill ${statusClass}">${prop.status}</span>
                    <span class="price-badge">$${price}/mo</span>
                </div>
                <div class="card-body">
                    <h3 class="property-title">${prop.title}</h3>
                    <p class="property-address"><i class="fa-solid fa-location-dot"></i> ${prop.address}, ${prop.city}</p>
                    <div class="property-specs">
                        <span><i class="fa-solid fa-bed"></i> ${prop.bedrooms} Beds</span>
                        <span><i class="fa-solid fa-bath"></i> ${prop.bathrooms} Baths</span>
                    </div>
                    <div class="card-footer">
                        <button class="btn btn-secondary btn-sm" onclick="viewPropertyDetails(${prop.id})">Details & Reviews</button>
                        <button class="btn btn-danger btn-sm" onclick="handleDeleteProperty(${prop.id})"><i class="fa-regular fa-trash-can"></i> Remove</button>
                    </div>
                </div>
            `;
            grid.appendChild(card);
        });

    } catch (err) {
        showToast(err.message, 'error');
    }
}

// --- RENTAL BOOKING REQUESTS (Landlord View) ---
async function loadLandlordRequests() {
    if (!state.currentUser) return;
    try {
        const res = await fetch(`/api/bookings?owner_id=${state.currentUser.id}`);
        if (!res.ok) throw new Error("Failed to load requests");
        const bookings = await res.json();
        
        // Show only pending bookings
        const pending = bookings.filter(b => b.status === 'Pending');

        const container = document.getElementById('landlord-requests-list');
        container.innerHTML = '';

        if (pending.length === 0) {
            container.innerHTML = `<div class="glass-card text-center" style="padding: 4rem;">
                <i class="fa-solid fa-circle-check" style="font-size: 3rem; color: var(--success); margin-bottom: 1rem;"></i>
                <h3>All caught up!</h3>
                <p style="color: var(--text-muted); margin-top: 0.5rem;">No pending tenant booking requests at the moment.</p>
            </div>`;
            return;
        }

        pending.forEach(b => {
            const card = document.createElement('div');
            card.className = 'request-card';
            
            const total = b.total_price.toLocaleString();
            
            card.innerHTML = `
                <div class="request-main">
                    <img src="${b.property_image}" class="request-img" alt="${b.property_title}">
                    <div class="request-details">
                        <h3 class="request-title">${b.property_title}</h3>
                        <p class="request-meta">Address: <strong>${b.property_address}</strong></p>
                        <p class="request-meta">Rent Duration: <strong>${b.start_date}</strong> to <strong>${b.end_date}</strong></p>
                        <p class="request-meta">Total Stay Value: <strong style="color: #60a5fa">$${total}</strong></p>
                        <div class="request-tenant-profile">
                            <i class="fa-solid fa-user-tie"></i> Applicant: <strong>${b.tenant_name}</strong> (${b.tenant_email})
                        </div>
                    </div>
                </div>
                <div class="request-actions">
                    <button class="btn btn-primary btn-sm" onclick="handleApproveBooking(${b.id})">
                        <i class="fa-regular fa-circle-check"></i> Approve
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="handleRejectBooking(${b.id})">
                        <i class="fa-regular fa-circle-xmark"></i> Reject
                    </button>
                </div>
            `;
            container.appendChild(card);
        });

    } catch (err) {
        showToast(err.message, 'error');
    }
}

// --- PROPERTY DETAILS MODAL WORKFLOW ---
async function viewPropertyDetails(propId) {
    try {
        const res = await fetch(`/api/properties`);
        const list = await res.json();
        const prop = list.find(p => p.id == propId);
        
        if (!prop) throw new Error("Property info not found");
        state.selectedProperty = prop;

        // Populate Modal Fields
        document.getElementById('modal-prop-image').src = prop.image_url;
        document.getElementById('modal-price-tag').textContent = `$${prop.price_per_month.toLocaleString()}/mo`;
        document.getElementById('modal-prop-title').textContent = prop.title;
        document.getElementById('modal-prop-address').innerHTML = `<i class="fa-solid fa-location-dot"></i> ${prop.address}, ${prop.city}`;
        document.getElementById('modal-prop-beds').innerHTML = `<i class="fa-solid fa-bed"></i> ${prop.bedrooms} Beds`;
        document.getElementById('modal-prop-baths').innerHTML = `<i class="fa-solid fa-bath"></i> ${prop.bathrooms} Baths`;
        document.getElementById('modal-prop-desc').textContent = prop.description;
        document.getElementById('modal-owner-name').textContent = prop.owner_name;
        document.getElementById('modal-owner-phone').textContent = prop.owner_phone;

        // Status Pill inside Modal
        const statusPill = document.getElementById('modal-prop-status');
        statusPill.textContent = prop.status;
        statusPill.className = `status-pill ${prop.status === 'Available' ? 'status-available' : 'status-rented'}`;

        // Configure Booking Form Widget Visibility
        const bookingWidget = document.getElementById('booking-widget');
        const startDateInput = document.getElementById('book-start-date');
        const endDateInput = document.getElementById('book-end-date');
        
        // Reset Inputs
        startDateInput.value = '';
        endDateInput.value = '';
        document.getElementById('booking-summary').style.display = 'none';

        // Display widget only if current user is a Tenant and property is Available
        if (state.currentUser.role === 'tenant' && prop.status === 'Available') {
            bookingWidget.style.display = 'flex';
        } else {
            bookingWidget.style.display = 'none';
        }

        // Configure Review Submission Form Visibility (only for Tenants)
        const reviewForm = document.getElementById('review-form');
        const reviewBtn = document.getElementById('write-review-toggle-btn');
        if (state.currentUser.role === 'tenant') {
            reviewBtn.style.display = 'inline-flex';
        } else {
            reviewBtn.style.display = 'none';
            reviewForm.classList.add('hidden');
        }

        // Fetch & Populate Reviews List
        loadPropertyReviews(propId);

        // Open Modal
        document.getElementById('details-modal').classList.remove('hidden');

    } catch (err) {
        showToast(err.message, 'error');
    }
}

function closeDetailsModal() {
    document.getElementById('details-modal').classList.add('hidden');
    state.selectedProperty = null;
}

// Fetch and load reviews for a property inside the details modal
async function loadPropertyReviews(propId) {
    try {
        const res = await fetch(`/api/reviews/${propId}`);
        const reviews = await res.json();
        
        const container = document.getElementById('modal-reviews-list');
        container.innerHTML = '';

        if (reviews.length === 0) {
            container.innerHTML = `<p style="color: var(--text-dim); font-size: 0.9rem; font-style: italic; padding: 0.5rem 0;">No reviews listed yet. Be the first to add one!</p>`;
            return;
        }

        reviews.forEach(r => {
            const div = document.createElement('div');
            div.className = 'review-item';
            
            // Build stars
            let stars = '';
            for (let i = 1; i <= 5; i++) {
                if (i <= r.rating) {
                    stars += '<i class="fa-solid fa-star"></i>';
                } else {
                    stars += '<i class="fa-regular fa-star"></i>';
                }
            }

            div.innerHTML = `
                <div class="review-meta-row">
                    <span class="review-author">${r.tenant_name}</span>
                    <span class="review-stars">${stars}</span>
                </div>
                <p class="review-comment-text">"${r.comment}"</p>
                <span class="review-date">${r.date}</span>
            `;
            container.appendChild(div);
        });

    } catch (err) {
        console.error("Reviews load error:", err);
    }
}

// --- BOOKING ACTION SUBMISSION ---
async function handleConfirmBooking() {
    const start = document.getElementById('book-start-date').value;
    const end = document.getElementById('book-end-date').value;

    if (!start || !end) {
        showToast("Please choose reservation dates.", "error");
        return;
    }
    
    if (new Date(end) <= new Date(start)) {
        showToast("Move-out date must be after the move-in date.", "error");
        return;
    }

    try {
        const bodyData = {
            property_id: state.selectedProperty.id,
            tenant_id: state.currentUser.id,
            start_date: start,
            end_date: end,
            total_price: state.selectedProperty.computedTotal
        };

        const res = await fetch('/api/bookings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyData)
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Booking submission failed.");

        showToast("Reservation request submitted! Waiting for owner's approval.", "success");
        closeDetailsModal();
        loadProperties(); // Reload properties grid
        updateStats();

    } catch (err) {
        showToast(err.message, "error");
    }
}

// --- LANDLORD ACTION: LIST A NEW HOME ---
async function handlePostProperty(event) {
    event.preventDefault();
    if (!state.currentUser || state.currentUser.role !== 'landlord') return;

    const title = document.getElementById('prop-title').value;
    const desc = document.getElementById('prop-description').value;
    const addr = document.getElementById('prop-address').value;
    const city = document.getElementById('prop-city').value;
    const price = document.getElementById('prop-price').value;
    const beds = document.getElementById('prop-bedrooms').value;
    const baths = document.getElementById('prop-bathrooms').value;
    const img = document.getElementById('prop-image').value;

    try {
        const bodyData = {
            title,
            description: desc,
            address: addr,
            city,
            price_per_month: parseFloat(price),
            bedrooms: parseInt(beds),
            bathrooms: parseInt(baths),
            image_url: img,
            owner_id: state.currentUser.id
        };

        const res = await fetch('/api/properties', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyData)
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed listing property.");

        showToast("Property listing created successfully!", "success");
        document.getElementById('add-property-form').reset();
        
        // Return to listings page
        switchTab('listings');
        updateStats();

    } catch (err) {
        showToast(err.message, "error");
    }
}

// Presets helper for list-property form
function setPresetImage(url) {
    document.getElementById('prop-image').value = url;
}

// --- LANDLORD ACTION: DELETE PROPERTY ---
async function handleDeleteProperty(propId) {
    if (!confirm("Are you sure you want to remove this property listing? This will cancel all linked bookings.")) return;

    try {
        const res = await fetch(`/api/properties/${propId}`, {
            method: 'DELETE'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed deleting property");

        showToast("Property listing removed.", "info");
        loadLandlordListings();
        updateStats();
        updateRequestsBadge();

    } catch (err) {
        showToast(err.message, "error");
    }
}

// --- LANDLORD ACTION: BOOKING APPROVALS ---
async function handleApproveBooking(bookingId) {
    try {
        const res = await fetch(`/api/bookings/${bookingId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'Approved' })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed approving booking.");

        showToast("Booking Approved! Property status updated.", "success");
        loadLandlordRequests();
        updateRequestsBadge();
        updateStats();

    } catch (err) {
        showToast(err.message, "error");
    }
}

async function handleRejectBooking(bookingId) {
    try {
        const res = await fetch(`/api/bookings/${bookingId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'Rejected' })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed rejecting booking.");

        showToast("Booking rejected.", "info");
        loadLandlordRequests();
        updateRequestsBadge();
        updateStats();

    } catch (err) {
        showToast(err.message, "error");
    }
}

// --- REVIEWS FORM HANDLERS ---
function toggleReviewForm() {
    const form = document.getElementById('review-form');
    form.classList.toggle('hidden');
    // Reset stars rating
    selectStarRating(0);
    document.getElementById('review-comment').value = '';
}

function selectStarRating(rating) {
    state.selectedReviewRating = rating;
    const stars = document.querySelectorAll('.star-opt');
    stars.forEach(s => {
        const itemRating = parseInt(s.getAttribute('data-rating'));
        if (itemRating <= rating) {
            s.className = 'fa-solid fa-star star-opt active';
        } else {
            s.className = 'fa-regular fa-star star-opt';
        }
    });
}

async function handlePostReview(event) {
    event.preventDefault();
    if (!state.selectedProperty || !state.currentUser) return;
    
    const comment = document.getElementById('review-comment').value;
    const rating = state.selectedReviewRating;

    if (rating === 0) {
        showToast("Please choose a star rating first.", "error");
        return;
    }

    try {
        const bodyData = {
            property_id: state.selectedProperty.id,
            tenant_id: state.currentUser.id,
            rating,
            comment
        };

        const res = await fetch('/api/reviews', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyData)
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed posting review.");

        showToast("Review submitted successfully!", "success");
        toggleReviewForm();
        loadPropertyReviews(state.selectedProperty.id); // Reload the list

    } catch (err) {
        showToast(err.message, "error");
    }
}

// --- TOAST NOTIFICATIONS BANNER ---
function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast toast-${type}`;
    
    // Auto fadeout after 4 seconds
    setTimeout(() => {
        toast.className = 'toast hidden';
    }, 4000);
}
