/*  ═══════════════════════════════════════════════════════════════════
    server.cpp — Minimal HTTP server for MST computation (Windows)
    Implements Prim's and Kruskal's algorithms with step tracking.
    Build:  g++ -o server.exe server.cpp -lws2_32 -std=c++17
    Run:    server.exe            (listens on http://localhost:8080)
    ═══════════════════════════════════════════════════════════════════ */

#include <iostream>
#include <sstream>
#include <string>
#include <vector>
#include <algorithm>
#include <queue>
#include <functional>
#include <numeric>
#include <cstring>
#include <cstdlib>

// Windows sockets
#ifdef _WIN32
#  pragma comment(lib,"ws2_32.lib")
#  include <winsock2.h>
#  include <ws2tcpip.h>
   typedef int socklen_t;
#else
#  include <sys/socket.h>
#  include <netinet/in.h>
#  include <unistd.h>
#  define SOCKET int
#  define INVALID_SOCKET (-1)
#  define closesocket close
#endif

/* ──────────────  Lightweight JSON helpers  ────────────── */

// A tiny recursive-descent JSON parser – enough for our request format.
// Supports: objects, arrays, strings, numbers (int). No booleans, nulls,
// or floats needed here.

enum JType { J_NULL, J_NUM, J_STR, J_ARR, J_OBJ };

struct JVal {
    JType type = J_NULL;
    int   num  = 0;
    std::string str;
    std::vector<JVal> arr;
    std::vector<std::pair<std::string,JVal>> obj;

    const JVal& operator[](const std::string& key) const {
        for (auto& kv : obj) if (kv.first == key) return kv.second;
        static JVal nil; return nil;
    }
    const JVal& operator[](size_t i) const { return arr[i]; }
    int  size() const { return type == J_ARR ? (int)arr.size() : (int)obj.size(); }
};

static void skipWS(const std::string& s, size_t& i) {
    while (i < s.size() && (s[i]==' '||s[i]=='\n'||s[i]=='\r'||s[i]=='\t')) ++i;
}

static JVal parseVal(const std::string& s, size_t& i);

static std::string parseStr(const std::string& s, size_t& i) {
    if (i >= s.size()) return "";
    ++i; // skip "
    std::string r;
    while (i < s.size() && s[i] != '"') {
        if (s[i] == '\\' && i + 1 < s.size()) { ++i; r += s[i++]; }
        else r += s[i++];
    }
    if (i < s.size()) ++i; // skip closing "
    return r;
}

static JVal parseVal(const std::string& s, size_t& i) {
    skipWS(s, i);
    JVal v;
    if (i >= s.size()) return v;

    if (s[i] == '"') {
        v.type = J_STR;
        v.str  = parseStr(s, i);
    } else if (s[i] == '{') {
        v.type = J_OBJ;
        ++i; skipWS(s, i);
        while (i < s.size() && s[i] != '}') {
            skipWS(s, i);
            if (i >= s.size() || s[i] == '}') break;
            std::string key = parseStr(s, i);
            skipWS(s, i);
            if (i < s.size() && s[i] == ':') ++i; // skip :
            JVal val = parseVal(s, i);
            v.obj.push_back({key, val});
            skipWS(s, i);
            if (i < s.size() && s[i] == ',') ++i;
        }
        if (i < s.size()) ++i; // skip }
    } else if (s[i] == '[') {
        v.type = J_ARR;
        ++i; skipWS(s, i);
        while (i < s.size() && s[i] != ']') {
            v.arr.push_back(parseVal(s, i));
            skipWS(s, i);
            if (i < s.size() && s[i] == ',') ++i;
        }
        if (i < s.size()) ++i; // skip ]
    } else {
        // number (possibly negative)
        v.type = J_NUM;
        std::string n;
        if (i < s.size() && s[i] == '-') { n += s[i++]; }
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') n += s[i++];
        try {
            if (!n.empty()) v.num = std::stoi(n);
        } catch (...) { v.num = 0; }
    }
    return v;
}

static JVal jsonParse(const std::string& s) {
    size_t i = 0;
    return parseVal(s, i);
}

/* ──────────────  Graph / Edge structures  ────────────── */

struct Edge {
    int from, to, weight;
};

struct Step {
    int from, to, weight, totalCost;
};

/* ──────────────  Prim's Algorithm  ────────────── */

std::vector<Step> primMST(int V, const std::vector<Edge>& edges) {
    // Adjacency list
    std::vector<std::vector<std::pair<int,int>>> adj(V);
    for (auto& e : edges) {
        adj[e.from].push_back({e.to, e.weight});
        adj[e.to].push_back({e.from, e.weight});
    }

    std::vector<bool> inMST(V, false);
    // {weight, from, to}
    using T = std::tuple<int,int,int>;
    std::priority_queue<T, std::vector<T>, std::greater<T>> pq;

    std::vector<Step> steps;
    int totalCost = 0;

    inMST[0] = true;
    for (auto& [nb, w] : adj[0]) pq.push({w, 0, nb});

    while (!pq.empty()) {
        auto [w, u, v] = pq.top(); pq.pop();
        if (inMST[v]) continue;

        inMST[v] = true;
        totalCost += w;
        steps.push_back({u, v, w, totalCost});

        for (auto& [nb, nw] : adj[v]) {
            if (!inMST[nb]) pq.push({nw, v, nb});
        }
    }
    return steps;
}

/* ──────────────  Kruskal's Algorithm  ────────────── */

class UnionFind {
    std::vector<int> parent, rank_;
public:
    UnionFind(int n) : parent(n), rank_(n, 0) {
        std::iota(parent.begin(), parent.end(), 0);
    }
    int find(int x) {
        while (parent[x] != x) x = parent[x] = parent[parent[x]]; // path compression
        return x;
    }
    bool unite(int a, int b) {
        a = find(a); b = find(b);
        if (a == b) return false;
        if (rank_[a] < rank_[b]) std::swap(a, b);
        parent[b] = a;
        if (rank_[a] == rank_[b]) ++rank_[a];
        return true;
    }
};

std::vector<Step> kruskalMST(int V, std::vector<Edge> edges) {
    std::sort(edges.begin(), edges.end(), [](const Edge& a, const Edge& b){
        return a.weight < b.weight;
    });

    UnionFind uf(V);
    std::vector<Step> steps;
    int totalCost = 0;

    for (auto& e : edges) {
        if (uf.unite(e.from, e.to)) {
            totalCost += e.weight;
            steps.push_back({e.from, e.to, e.weight, totalCost});
        }
    }
    return steps;
}

/* ──────────────  Build JSON response  ────────────── */

std::string stepsToJSON(const std::vector<Step>& steps) {
    int total = steps.empty() ? 0 : steps.back().totalCost;
    std::ostringstream os;
    os << "{\"steps\":[";
    for (size_t i = 0; i < steps.size(); ++i) {
        auto& s = steps[i];
        if (i) os << ',';
        os << "{\"from\":" << s.from
           << ",\"to\":"   << s.to
           << ",\"weight\":" << s.weight
           << ",\"totalCost\":" << s.totalCost << '}';
    }
    os << "],\"totalCost\":" << total << '}';
    return os.str();
}

/* ──────────────  HTTP helpers  ────────────── */

std::string httpResponse(int code, const std::string& body,
                         const std::string& contentType = "application/json") {
    std::ostringstream h;
    h << "HTTP/1.1 " << code << " OK\r\n"
      << "Content-Type: " << contentType << "\r\n"
      << "Content-Length: " << body.size() << "\r\n"
      << "Access-Control-Allow-Origin: *\r\n"
      << "Access-Control-Allow-Methods: POST, OPTIONS\r\n"
      << "Access-Control-Allow-Headers: Content-Type\r\n"
      << "Connection: close\r\n\r\n"
      << body;
    return h.str();
}

/* ──────────────  Handle request  ────────────── */

std::string handleRequest(const std::string& raw) {
    try {
        // Parse method & path from first line
        std::istringstream iss(raw);
        std::string method, path;
        iss >> method >> path;

        if (method.empty()) return "";

        std::cout << "[LOG] " << method << " " << path << std::endl;

        // CORS preflight
        if (method == "OPTIONS") {
            return httpResponse(204, "");
        }

        if (method == "POST" && path == "/mst") {
            // Extract body (after \r\n\r\n)
            auto pos = raw.find("\r\n\r\n");
            std::string body = (pos != std::string::npos) ? raw.substr(pos + 4) : "";

            if (body.empty()) return httpResponse(400, "{\"error\":\"Empty body\"}");

            JVal req = jsonParse(body);
            if (req.type != J_OBJ) return httpResponse(400, "{\"error\":\"Invalid JSON object\"}");

            std::string algo = req["algorithm"].str;

            // Collect unique node IDs and remap to [0..V-1]
            std::vector<int> nodeIds;
            const JVal& nodesArr = req["nodes"];
            for (int i = 0; i < nodesArr.size(); ++i)
                nodeIds.push_back(nodesArr[i].num);
            
            if (nodeIds.empty()) return httpResponse(400, "{\"error\":\"No nodes provided\"}");

            std::sort(nodeIds.begin(), nodeIds.end());
            nodeIds.erase(std::unique(nodeIds.begin(), nodeIds.end()), nodeIds.end());
            int V = (int)nodeIds.size();

            auto remap = [&](int id) -> int {
                auto it = std::lower_bound(nodeIds.begin(), nodeIds.end(), id);
                if (it == nodeIds.end() || *it != id) return -1;
                return (int)(it - nodeIds.begin());
            };

            std::vector<Edge> edges;
            const JVal& edgesArr = req["edges"];
            for (int i = 0; i < edgesArr.size(); ++i) {
                auto& e = edgesArr[i];
                int u = remap(e["from"].num);
                int v = remap(e["to"].num);
                if (u == -1 || v == -1) continue; // Skip invalid edges
                edges.push_back({u, v, e["weight"].num});
            }

            std::vector<Step> steps;
            if (algo == "prim")
                steps = primMST(V, edges);
            else
                steps = kruskalMST(V, edges);

            // Un-remap node IDs back to originals
            for (auto& s : steps) {
                if (s.from >= 0 && s.from < V) s.from = nodeIds[s.from];
                if (s.to >= 0 && s.to < V) s.to   = nodeIds[s.to];
            }

            return httpResponse(200, stepsToJSON(steps));
        }

        return httpResponse(404, "{\"error\":\"Not found\"}");
    } catch (const std::exception& e) {
        std::cerr << "[ERROR] Exception in handleRequest: " << e.what() << std::endl;
        return httpResponse(500, "{\"error\":\"Internal server error\"}");
    } catch (...) {
        std::cerr << "[ERROR] Unknown exception in handleRequest" << std::endl;
        return httpResponse(500, "{\"error\":\"Unknown error\"}");
    }
}

/* ──────────────  Main — Socket Server  ────────────── */

int main() {
#ifdef _WIN32
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2,2), &wsa) != 0) {
        std::cerr << "WSAStartup failed\n"; return 1;
    }
#endif

    SOCKET srv = socket(AF_INET, SOCK_STREAM, 0);
    if (srv == INVALID_SOCKET) { std::cerr << "socket() failed\n"; return 1; }

    int opt = 1;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, (const char*)&opt, sizeof(opt));

    sockaddr_in addr{};
    addr.sin_family      = AF_INET;
    addr.sin_addr.s_addr = INADDR_ANY;
    addr.sin_port        = htons(8080);

    if (bind(srv, (sockaddr*)&addr, sizeof(addr)) < 0) {
        std::cerr << "bind() failed — is port 8080 already in use?\n"; return 1;
    }
    listen(srv, 8);

    std::cout << "=== MST Server listening on http://localhost:8080 ===\n";

    while (true) {
        sockaddr_in client{};
        socklen_t clen = sizeof(client);
        SOCKET conn = accept(srv, (sockaddr*)&client, &clen);
        if (conn == INVALID_SOCKET) continue;

        try {
            // Read full request (simple: up to 64 KB)
            std::string buf(65536, '\0');
            int n = recv(conn, &buf[0], (int)buf.size() - 1, 0);
            if (n > 0) {
                buf.resize(n);
                std::string resp = handleRequest(buf);
                if (!resp.empty()) {
                    send(conn, resp.c_str(), (int)resp.size(), 0);
                }
            }
        } catch (...) {
            std::cerr << "[ERROR] Critical failure in request loop" << std::endl;
        }
        closesocket(conn);
    }

#ifdef _WIN32
    WSACleanup();
#endif
    return 0;
}
