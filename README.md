# MST Visualizer — Interactive Minimum Spanning Tree Algorithm Visualizer

An interactive, web-based tool for visually constructing graphs and watching **Prim's** and **Kruskal's** algorithms build the Minimum Spanning Tree step-by-step. Built for educational purposes — ideal for **Design and Analysis of Algorithms** courses.

---

## Project Structure

```
mst-visualizer/
├── frontend/
│   ├── index.html      ← Main page (canvas + side panel)
│   ├── style.css       ← Dark glassmorphism theme
│   ├── graph.js        ← Interactive canvas graph builder
│   └── app.js          ← UI wiring, backend calls, animation
├── backend/
│   └── server.cpp      ← C++ HTTP server with algorithm implementations
└── README.md
```

---

## Algorithms

### Prim's Algorithm
* Uses adjacency list + min-heap (priority queue)
* **Time Complexity:** O(E log V)
* **Space Complexity:** O(V + E)

### Kruskal's Algorithm
* Sorts edges by weight, uses Union-Find (disjoint set) with path compression and union by rank
* **Time Complexity:** O(E log E)
* **Space Complexity:** O(V)

---

## Prerequisites

| Tool | Purpose |
|------|---------|
| **g++ (MinGW)** or **MSVC** | Compile the C++ backend |
| **Any modern browser** | Run the frontend (Chrome, Edge, Firefox) |

> If you don't have g++, install [MinGW-w64](https://www.mingw-w64.org/) or use the Visual Studio Developer Command Prompt.

---

## How to Build & Run

### 1. Compile the C++ backend

Open a terminal in the `backend/` folder and run:

```bash
g++ -o server.exe server.cpp -lws2_32 -std=c++17
```

Or with MSVC:

```bash
cl /EHsc /std:c++17 server.cpp ws2_32.lib
```

### 2. Start the server

```bash
cd backend
./server.exe
```

You should see:

```
=== MST Server listening on http://localhost:8080 ===
```

### 3. Open the frontend

Open `frontend/index.html` in your browser. You can simply double-click the file, or serve it with any local server:

```bash
# Python quick server (optional)
cd frontend
python -m http.server 3000
```

Then visit `http://localhost:3000`.

---

## How to Use

1. **Add nodes** — Click anywhere on the dark canvas.
2. **Create edges** — Click and drag from one node to another. A dialog will prompt you for the edge weight.
3. **Rearrange** — Drag a node (without reaching another node) to reposition it.
4. **Run an algorithm** — Click **▶ Prim's Algorithm** or **▶ Kruskal's Algorithm**.
5. **Watch** — The MST builds step-by-step with highlighted edges and a live cost counter.
6. **Reset** — Click **⟳ Reset Graph** to clear everything and start over.

---

## API Reference

The frontend communicates with the backend via a single endpoint:

### `POST /mst`

**Request:**
```json
{
  "algorithm": "prim",
  "nodes": [0, 1, 2, 3],
  "edges": [
    {"from": 0, "to": 1, "weight": 4},
    {"from": 0, "to": 2, "weight": 2},
    {"from": 1, "to": 3, "weight": 3}
  ]
}
```

**Response:**
```json
{
  "steps": [
    {"from": 0, "to": 2, "weight": 2, "totalCost": 2},
    {"from": 0, "to": 1, "weight": 4, "totalCost": 6},
    {"from": 1, "to": 3, "weight": 3, "totalCost": 9}
  ],
  "totalCost": 9
}
```

---

## License

This project is for educational purposes. Free to use and modify.
