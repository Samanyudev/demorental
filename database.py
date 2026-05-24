import sqlite3
import os

DB_PATH = 'rentals.db'

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    # If db already exists, remove it to fresh-seed
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)
        print("Removed existing database to perform a fresh seeding...")

    conn = get_db_connection()
    cursor = conn.cursor()

    # Create users table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            role TEXT CHECK(role IN ('landlord', 'tenant')) NOT NULL,
            phone TEXT NOT NULL
        )
    ''')

    # Create properties table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS properties (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            address TEXT NOT NULL,
            city TEXT NOT NULL,
            price_per_month REAL NOT NULL,
            bedrooms INTEGER NOT NULL,
            bathrooms INTEGER NOT NULL,
            status TEXT CHECK(status IN ('Available', 'Rented')) DEFAULT 'Available',
            image_url TEXT NOT NULL,
            owner_id INTEGER NOT NULL,
            FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
        )
    ''')

    # Create bookings table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            property_id INTEGER NOT NULL,
            tenant_id INTEGER NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            total_price REAL NOT NULL,
            status TEXT CHECK(status IN ('Pending', 'Approved', 'Rejected')) DEFAULT 'Pending',
            FOREIGN KEY (property_id) REFERENCES properties (id) ON DELETE CASCADE,
            FOREIGN KEY (tenant_id) REFERENCES users (id) ON DELETE CASCADE
        )
    ''')

    # Create reviews table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            property_id INTEGER NOT NULL,
            tenant_id INTEGER NOT NULL,
            rating INTEGER CHECK(rating >= 1 AND rating <= 5) NOT NULL,
            comment TEXT NOT NULL,
            date TEXT NOT NULL,
            FOREIGN KEY (property_id) REFERENCES properties (id) ON DELETE CASCADE,
            FOREIGN KEY (tenant_id) REFERENCES users (id) ON DELETE CASCADE
        )
    ''')

    # Seed Users
    users_data = [
        # Landlords
        ("Alice Vance", "alice@rentals.com", "landlord", "+1 (555) 019-2834"),
        ("David Miller", "david@rentals.com", "landlord", "+1 (555) 012-9876"),
        # Tenants
        ("Bob Smith", "bob@rentals.com", "tenant", "+1 (555) 014-4321"),
        ("Sarah Conner", "sarah@rentals.com", "tenant", "+1 (555) 017-5678")
    ]

    cursor.executemany(
        "INSERT INTO users (name, email, role, phone) VALUES (?, ?, ?, ?)",
        users_data
    )
    conn.commit()

    # Retrieve ids to link relations correctly
    cursor.execute("SELECT id, name FROM users")
    users = {row['name']: row['id'] for row in cursor.fetchall()}

    # Seed Properties
    properties_data = [
        (
            "Luxury Glass Penthouse",
            "Stunning high-rise apartment with floor-to-ceiling glass windows offering panoramic city views. Fully furnished with high-end designer interior and state-of-the-art automation.",
            "742 Evergreen Terrace", "Seattle", 3200.0, 3, 2, "Available",
            "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80",
            users["Alice Vance"]
        ),
        (
            "Cozy Urban Brick Loft",
            "Charming industrial brick loft located in the heart of downtown. Features exposed beams, hardwood floors, high ceilings, and walking distance to cafes and public transit.",
            "1208 Pine Street, Apt 4B", "Seattle", 1850.0, 1, 1, "Available",
            "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80",
            users["Alice Vance"]
        ),
        (
            "Pacific Shores Beach House",
            "Beautiful seaside villa with private beach access. Ideal for viewing gorgeous sunsets. Features a large wooden deck, outdoor shower, open-concept kitchen, and fireplace.",
            "402 Ocean Drive", "Miami", 4500.0, 4, 3, "Available",
            "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80",
            users["David Miller"]
        ),
        (
            "Modern A-Frame Forest Cabin",
            "Escape the hustle and bustle in this architectural forest cabin. Features a huge triangular glass wall, outdoor hot tub, wood stove, and scenic hiking trails nearby.",
            "892 Whispering Pines Rd", "Denver", 2100.0, 2, 1, "Available",
            "https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=800&q=80",
            users["David Miller"]
        )
    ]

    cursor.executemany(
        """INSERT INTO properties 
           (title, description, address, city, price_per_month, bedrooms, bathrooms, status, image_url, owner_id) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        properties_data
    )
    conn.commit()

    # Retrieve property ids to seed bookings & reviews
    cursor.execute("SELECT id, title FROM properties")
    properties = {row['title']: row['id'] for row in cursor.fetchall()}

    # Seed Bookings
    bookings_data = [
        (properties["Cozy Urban Brick Loft"], users["Bob Smith"], "2026-06-01", "2026-11-30", 11100.0, "Approved"),
        (properties["Luxury Glass Penthouse"], users["Sarah Conner"], "2026-07-15", "2026-08-15", 3200.0, "Pending")
    ]

    # For the approved booking, let's mark that property as 'Rented' to show DB state
    cursor.execute(
        "UPDATE properties SET status = 'Rented' WHERE id = ?",
        (properties["Cozy Urban Brick Loft"],)
    )

    cursor.executemany(
        """INSERT INTO bookings 
           (property_id, tenant_id, start_date, end_date, total_price, status) 
           VALUES (?, ?, ?, ?, ?, ?)""",
        bookings_data
    )
    conn.commit()

    # Seed Reviews
    reviews_data = [
        (properties["Cozy Urban Brick Loft"], users["Bob Smith"], 5, "Fabulous location and beautiful brick aesthetics! Landlord was super responsive.", "2026-05-10"),
        (properties["Modern A-Frame Forest Cabin"], users["Sarah Conner"], 4, "Extremely peaceful get-away. The hot tub was amazing, just a bit far from grocery stores.", "2026-04-20")
    ]

    cursor.executemany(
        "INSERT INTO reviews (property_id, tenant_id, rating, comment, date) VALUES (?, ?, ?, ?, ?)",
        reviews_data
    )
    conn.commit()

    print("Database initialized and populated with mock data successfully!")
    conn.close()

if __name__ == '__main__':
    init_db()
