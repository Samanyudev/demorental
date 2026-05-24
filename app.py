from flask import Flask, jsonify, request, render_template
import sqlite3
from datetime import datetime

app = Flask(__name__)
DB_PATH = 'rentals.db'

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

# Render Main Dashboard
@app.route('/')
def index():
    return render_template('index.html')

# --- USERS API ---
@app.route('/api/users', methods=['GET'])
def get_users():
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users")
    users = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(users)

# --- PROPERTIES API ---
@app.route('/api/properties', methods=['GET'])
def get_properties():
    search = request.args.get('search', '').strip()
    min_price = request.args.get('min_price')
    max_price = request.args.get('max_price')
    bedrooms = request.args.get('bedrooms')
    owner_id = request.args.get('owner_id')
    status = request.args.get('status')

    query = """
        SELECT p.*, u.name as owner_name, u.email as owner_email, u.phone as owner_phone
        FROM properties p
        JOIN users u ON p.owner_id = u.id
        WHERE 1=1
    """
    params = []

    if search:
        query += " AND (p.title LIKE ? OR p.description LIKE ? OR p.city LIKE ?)"
        like_search = f"%{search}%"
        params.extend([like_search, like_search, like_search])

    if min_price:
        query += " AND p.price_per_month >= ?"
        params.append(float(min_price))

    if max_price:
        query += " AND p.price_per_month <= ?"
        params.append(float(max_price))

    if bedrooms:
        query += " AND p.bedrooms >= ?"
        params.append(int(bedrooms))

    if owner_id:
        query += " AND p.owner_id = ?"
        params.append(int(owner_id))

    if status:
        query += " AND p.status = ?"
        params.append(status)

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(query, params)
    properties = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(properties)

@app.route('/api/properties', methods=['POST'])
def add_property():
    data = request.json
    required_fields = ['title', 'description', 'address', 'city', 'price_per_month', 'bedrooms', 'bathrooms', 'image_url', 'owner_id']
    
    # Validation
    if not all(k in data for k in required_fields):
        return jsonify({"error": "Missing required fields"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """INSERT INTO properties 
               (title, description, address, city, price_per_month, bedrooms, bathrooms, image_url, owner_id, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Available')""",
            (
                data['title'], data['description'], data['address'], data['city'],
                float(data['price_per_month']), int(data['bedrooms']), int(data['bathrooms']),
                data['image_url'], int(data['owner_id'])
            )
        )
        conn.commit()
        property_id = cursor.lastrowid
        return jsonify({"message": "Property added successfully", "id": property_id}), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

@app.route('/api/properties/<int:prop_id>', methods=['DELETE'])
def delete_property(prop_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM properties WHERE id = ?", (prop_id,))
        conn.commit()
        return jsonify({"message": "Property deleted successfully"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

# --- BOOKINGS API ---
@app.route('/api/bookings', methods=['GET'])
def get_bookings():
    tenant_id = request.args.get('tenant_id')
    owner_id = request.args.get('owner_id')

    query = """
        SELECT b.*, p.title as property_title, p.image_url as property_image, p.address as property_address,
               p.price_per_month, u_tenant.name as tenant_name, u_tenant.email as tenant_email,
               u_owner.name as owner_name
        FROM bookings b
        JOIN properties p ON b.property_id = p.id
        JOIN users u_tenant ON b.tenant_id = u_tenant.id
        JOIN users u_owner ON p.owner_id = u_owner.id
        WHERE 1=1
    """
    params = []

    if tenant_id:
        query += " AND b.tenant_id = ?"
        params.append(int(tenant_id))

    if owner_id:
        query += " AND p.owner_id = ?"
        params.append(int(owner_id))

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(query, params)
    bookings = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(bookings)

@app.route('/api/bookings', methods=['POST'])
def create_booking():
    data = request.json
    required_fields = ['property_id', 'tenant_id', 'start_date', 'end_date', 'total_price']

    if not all(k in data for k in required_fields):
        return jsonify({"error": "Missing required fields"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Check if already booked
        cursor.execute("SELECT status FROM properties WHERE id = ?", (data['property_id'],))
        prop = cursor.fetchone()
        if not prop:
            return jsonify({"error": "Property not found"}), 404
        if prop['status'] == 'Rented':
            return jsonify({"error": "Property is currently rented"}), 400

        # Insert booking
        cursor.execute(
            """INSERT INTO bookings (property_id, tenant_id, start_date, end_date, total_price, status)
               VALUES (?, ?, ?, ?, ?, 'Pending')""",
            (
                int(data['property_id']), int(data['tenant_id']),
                data['start_date'], data['end_date'], float(data['total_price'])
            )
        )
        conn.commit()
        booking_id = cursor.lastrowid
        return jsonify({"message": "Booking request submitted", "id": booking_id}), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

@app.route('/api/bookings/<int:booking_id>/status', methods=['PATCH'])
def update_booking_status(booking_id):
    data = request.json
    status = data.get('status')

    if status not in ['Approved', 'Rejected']:
        return jsonify({"error": "Invalid status value"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Get booking info first
        cursor.execute("SELECT property_id, status FROM bookings WHERE id = ?", (booking_id,))
        booking = cursor.fetchone()
        if not booking:
            return jsonify({"error": "Booking not found"}), 404

        # Update booking status
        cursor.execute("UPDATE bookings SET status = ? WHERE id = ?", (status, booking_id))

        # If approved, update property status to Rented and reject all other pending bookings for the same property
        if status == 'Approved':
            cursor.execute("UPDATE properties SET status = 'Rented' WHERE id = ?", (booking['property_id'],))
            cursor.execute(
                "UPDATE bookings SET status = 'Rejected' WHERE id != ? AND property_id = ? AND status = 'Pending'",
                (booking_id, booking['property_id'])
            )
        elif status == 'Rejected' and booking['status'] == 'Approved':
            # Reverting back to available if landlord decides to reject a previously approved booking
            cursor.execute("UPDATE properties SET status = 'Available' WHERE id = ?", (booking['property_id'],))

        conn.commit()
        return jsonify({"message": f"Booking status updated to {status}"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

# --- REVIEWS API ---
@app.route('/api/reviews', methods=['POST'])
def add_review():
    data = request.json
    required_fields = ['property_id', 'tenant_id', 'rating', 'comment']

    if not all(k in data for k in required_fields):
        return jsonify({"error": "Missing required fields"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        today = datetime.now().strftime("%Y-%m-%d")
        cursor.execute(
            """INSERT INTO reviews (property_id, tenant_id, rating, comment, date)
               VALUES (?, ?, ?, ?, ?)""",
            (
                int(data['property_id']), int(data['tenant_id']),
                int(data['rating']), data['comment'], today
            )
        )
        conn.commit()
        return jsonify({"message": "Review added successfully"}), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

@app.route('/api/reviews/<int:prop_id>', methods=['GET'])
def get_reviews(prop_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """SELECT r.*, u.name as tenant_name 
           FROM reviews r 
           JOIN users u ON r.tenant_id = u.id 
           WHERE r.property_id = ? 
           ORDER BY r.date DESC""",
        (prop_id,)
    )
    reviews = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(reviews)

@app.route('/api/setup-city-listings', methods=['POST'])
def setup_city_listings():
    data = request.json
    city = data.get('city', '').strip()
    if not city:
        return jsonify({"error": "City name is required"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Get landlord user ids
        cursor.execute("SELECT id FROM users WHERE role = 'landlord'")
        landlords = [row['id'] for row in cursor.fetchall()]
        if not landlords:
            cursor.execute("INSERT INTO users (name, email, role, phone) VALUES (?, ?, ?, ?)",
                           ("Local Agent", "agent@rentals.com", "landlord", "+1 (555) 999-8888"))
            conn.commit()
            landlord_id = cursor.lastrowid
        else:
            landlord_id = landlords[0]

        # Clean existing properties and bookings to prevent constraints violations
        cursor.execute("DELETE FROM bookings")
        cursor.execute("DELETE FROM reviews")
        cursor.execute("DELETE FROM properties")

        # Define 4 localized properties
        local_properties = [
            (
                f"Luxury {city} Skyline Penthouse",
                f"A premium high-rise residence featuring panoramic views of {city}. Exquisite design, private elevator, gourmet kitchen, and access to a rooftop pool and sky lounge.",
                f"102 Grand Avenue, Suite 40B", city, 3400.0, 3, 3, "Available",
                "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80",
                landlord_id
            ),
            (
                f"Cozy {city} Downtown Loft",
                f"Charming industrial loft space in the heart of active {city}. High wood-beamed ceilings, brick accents, large windows letting in ample light, and walking distance to local transit.",
                f"48 Pine Boulevard", city, 1950.0, 1, 1, "Available",
                "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80",
                landlord_id
            ),
            (
                f"Greenwood Villa in {city}",
                f"Spacious family villa nestled in a quiet, green residential area of {city}. Large private garden lawn, fireplace, modern kitchen appliances, and 2-car garage.",
                f"712 Whispering Oaks Drive", city, 2800.0, 4, 3, "Available",
                "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80",
                landlord_id
            ),
            (
                f"Modern {city} Garden Studio",
                f"Sleek and compact studio apartment with a private backyard deck. Energy-efficient heating, smart lock system, and clean minimalist layouts. Ideal for professionals.",
                f"236 Elm Crescent", city, 1450.0, 1, 1, "Available",
                "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=800&q=80",
                landlord_id
            )
        ]

        cursor.executemany(
            """INSERT INTO properties 
               (title, description, address, city, price_per_month, bedrooms, bathrooms, status, image_url, owner_id) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            local_properties
        )
        conn.commit()
        
        return jsonify({"message": f"Successfully generated rent listings for {city}!"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        conn.close()

if __name__ == '__main__':
    app.run(debug=True, port=5000)
