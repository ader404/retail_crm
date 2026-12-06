"""Tetris using tkinter (no extra dependencies).

Controls: Left/Right move, Up rotate, Down soft drop, Space hard drop,
P pause, R restart.
"""
import random
import tkinter as tk

COLS, ROWS, CELL = 10, 20, 30
SHAPES = {
    "I": [(0, 1), (1, 1), (2, 1), (3, 1)],
    "O": [(1, 0), (2, 0), (1, 1), (2, 1)],
    "T": [(1, 0), (0, 1), (1, 1), (2, 1)],
    "S": [(1, 0), (2, 0), (0, 1), (1, 1)],
    "Z": [(0, 0), (1, 0), (1, 1), (2, 1)],
    "J": [(0, 0), (0, 1), (1, 1), (2, 1)],
    "L": [(2, 0), (0, 1), (1, 1), (2, 1)],
}
COLORS = {"I": "#00cfcf", "O": "#e8d000", "T": "#a000d0", "S": "#00c000",
          "Z": "#d00000", "J": "#0050e0", "L": "#e88000"}
SCORES = {0: 0, 1: 100, 2: 300, 3: 500, 4: 800}


class Tetris:
    def __init__(self, root):
        self.root = root
        root.title("Tetris")
        self.canvas = tk.Canvas(root, width=COLS * CELL + 160,
                                height=ROWS * CELL, bg="#111")
        self.canvas.pack()
        root.bind("<Key>", self.on_key)
        self.reset()
        self.tick()

    def reset(self):
        self.board = [[None] * COLS for _ in range(ROWS)]
        self.score = 0
        self.lines = 0
        self.level = 1
        self.over = False
        self.paused = False
        self.bag = []
        self.next_kind = self.draw_piece()
        self.spawn()

    def draw_piece(self):
        if not self.bag:
            self.bag = list(SHAPES)
            random.shuffle(self.bag)
        return self.bag.pop()

    def spawn(self):
        self.kind = self.next_kind
        self.next_kind = self.draw_piece()
        self.cells = list(SHAPES[self.kind])
        self.x, self.y = 3, 0
        if not self.fits(self.cells, self.x, self.y):
            self.over = True

    def fits(self, cells, ox, oy):
        for cx, cy in cells:
            x, y = cx + ox, cy + oy
            if x < 0 or x >= COLS or y >= ROWS:
                return False
            if y >= 0 and self.board[y][x]:
                return False
        return True

    def rotate(self):
        if self.kind == "O":
            return
        size = 4 if self.kind == "I" else 3
        rotated = [(size - 1 - cy, cx) for cx, cy in self.cells]
        for kick in (0, -1, 1, -2, 2):
            if self.fits(rotated, self.x + kick, self.y):
                self.cells, self.x = rotated, self.x + kick
                return

    def move(self, dx, dy):
        if self.fits(self.cells, self.x + dx, self.y + dy):
            self.x += dx
            self.y += dy
            return True
        return False

    def lock(self):
        for cx, cy in self.cells:
            x, y = cx + self.x, cy + self.y
            if y >= 0:
                self.board[y][x] = COLORS[self.kind]
        full = [r for r in range(ROWS) if all(self.board[r])]
        for r in full:
            del self.board[r]
            self.board.insert(0, [None] * COLS)
        self.score += SCORES[len(full)] * self.level
        self.lines += len(full)
        self.level = self.lines // 10 + 1
        self.spawn()

    def hard_drop(self):
        while self.move(0, 1):
            self.score += 2
        self.lock()

    def on_key(self, e):
        k = e.keysym.lower()
        if k == "r":
            self.reset()
        elif k == "p" and not self.over:
            self.paused = not self.paused
        elif self.over or self.paused:
            pass
        elif k == "left":
            self.move(-1, 0)
        elif k == "right":
            self.move(1, 0)
        elif k == "up":
            self.rotate()
        elif k == "down":
            if self.move(0, 1):
                self.score += 1
            else:
                self.lock()
        elif k == "space":
            self.hard_drop()
        self.render()

    def tick(self):
        if not self.over and not self.paused:
            if not self.move(0, 1):
                self.lock()
            self.render()
        delay = max(80, 600 - (self.level - 1) * 50)
        self.root.after(delay, self.tick)

    def block(self, x, y, color, ox=0, oy=0):
        px, py = ox + x * CELL, oy + y * CELL
        self.canvas.create_rectangle(px, py, px + CELL, py + CELL,
                                     fill=color, outline="#222")

    def render(self):
        c = self.canvas
        c.delete("all")
        for y in range(ROWS):
            for x in range(COLS):
                if self.board[y][x]:
                    self.block(x, y, self.board[y][x])
        if not self.over:
            gy = self.y
            while self.fits(self.cells, self.x, gy + 1):
                gy += 1
            for cx, cy in self.cells:
                px, py = (cx + self.x) * CELL, (cy + gy) * CELL
                c.create_rectangle(px, py, px + CELL, py + CELL,
                                   outline=COLORS[self.kind])
            for cx, cy in self.cells:
                self.block(cx + self.x, cy + self.y, COLORS[self.kind])
        sx = COLS * CELL + 15
        c.create_text(sx, 20, anchor="w", fill="white",
                      text=f"Score: {self.score}", font=("Arial", 12))
        c.create_text(sx, 45, anchor="w", fill="white",
                      text=f"Lines: {self.lines}", font=("Arial", 12))
        c.create_text(sx, 70, anchor="w", fill="white",
                      text=f"Level: {self.level}", font=("Arial", 12))
        c.create_text(sx, 110, anchor="w", fill="white", text="Next:")
        for cx, cy in SHAPES[self.next_kind]:
            self.block(cx, cy, COLORS[self.next_kind], sx, 130)
        if self.over or self.paused:
            msg = "GAME OVER\nPress R" if self.over else "PAUSED"
            c.create_text(COLS * CELL / 2, ROWS * CELL / 2, fill="white",
                          text=msg, font=("Arial", 22, "bold"),
                          justify="center")


if __name__ == "__main__":
    root = tk.Tk()
    root.resizable(False, False)
    Tetris(root)
    root.mainloop()
