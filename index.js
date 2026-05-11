require('dotenv').config();
const express = require('express');
const { program } = require('commander');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const swaggerJsDoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');
const mongoose = require('mongoose');

program
  .option('-h, --host <host>', 'Server address', process.env.HOST || '0.0.0.0')
  .option('-p, --port <port>', 'Server port', process.env.PORT || 3000)
  .option('-c, --cache <path>', 'Path to cache directory', process.env.CACHE_DIR || './cache')
  .parse(process.argv);

const options = program.opts();

if (!fs.existsSync(options.cache)) {
  fs.mkdirSync(options.cache, { recursive: true });
}

const dbUri = process.env.DB_URI || 'mongodb://mongodb:27017/inventory_db';
mongoose.connect(dbUri)
  .then(() => console.log('Connected to MongoDB successfully'))
  .catch(err => console.error('MongoDB connection error:', err));

const itemSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  inventory_name: { type: String, required: true },
  description: String,
  photo: String
});

const Inventory = mongoose.model('Inventory', itemSchema);

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const swaggerOptions = {
  swaggerDefinition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory Service API',
      version: '1.1.0',
      description: 'API для керування інвентарем (Lab 7)',
    },
    servers: [{ url: `http://${options.host}:${options.port}` }],
  },
  apis: ['./index.js'],
};

const swaggerDocs = swaggerJsDoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, options.cache),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});
const upload = multer({ storage });

// --- SWAGGER SCHEMAS ---

/**
 * @swagger
 * components:
 *   schemas:
 *     InventoryItem:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *         inventory_name:
 *           type: string
 *         description:
 *           type: string
 *         photo:
 *           type: string
 *         photo_url:
 *           type: string
 */

// --- API ЕНДПОІНТИ ---

/**
 * @swagger
 * /register:
 *   post:
 *     summary: Реєстрація нового пристрою
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               inventory_name:
 *                 type: string
 *               description:
 *                 type: string
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Успішно створено
 */
app.post('/register', upload.single('photo'), async (req, res) => {
  try {
    const { inventory_name, description } = req.body;
    if (!inventory_name) return res.status(400).send('Bad Request: inventory_name is required');

    const newItem = new Inventory({
      id: uuidv4(),
      inventory_name,
      description: description || '',
      photo: req.file ? req.file.filename : null
    });

    await newItem.save();
    res.status(201).json(newItem);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /inventory:
 *   get:
 *     summary: Отримати список усіх речей
 *     responses:
 *       200:
 *         description: Список об'єктів
 */
app.get('/inventory', async (req, res) => {
  try {
    const items = await Inventory.find();
    const list = items.map(item => ({
      ...item._doc,
      photo_url: item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : null
    }));
    res.status(200).json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /inventory/{id}:
 *   get:
 *     summary: Отримати інформацію про річ
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Деталі речи
 */
app.get('/inventory/:id', async (req, res) => {
  try {
    const item = await Inventory.findOne({ id: req.params.id });
    if (!item) return res.status(404).send('Not Found');
    res.status(200).json({
      ...item._doc,
      photo_url: item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : null
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/inventory/:id', async (req, res) => {
  try {
    const { inventory_name, description } = req.body;
    const item = await Inventory.findOneAndUpdate(
      { id: req.params.id },
      { inventory_name, description },
      { new: true }
    );
    if (!item) return res.status(404).send('Not Found');
    res.status(200).json(item);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/inventory/:id', async (req, res) => {
  try {
    const item = await Inventory.findOne({ id: req.params.id });
    if (!item) return res.status(404).send('Not Found');

    if (item.photo) {
      try { fs.unlinkSync(path.join(options.cache, item.photo)); } catch (e) {}
    }
    await Inventory.deleteOne({ id: req.params.id });
    res.status(200).send('Deleted');
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   get:
 *     summary: Отримати фото речи
 */
app.get('/inventory/:id/photo', async (req, res) => {
  try {
    const item = await Inventory.findOne({ id: req.params.id });
    if (!item || !item.photo) return res.status(404).send('Not Found');
    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(path.join(__dirname, options.cache, item.photo));
  } catch (error) {
    res.status(500).send('Error');
  }
});

const searchHandler = async (req, res) => {
  try {
    const id = req.method === 'POST' ? req.body.id : req.query.id;
    const hasPhoto = req.method === 'POST' ? req.body.has_photo : req.query.has_photo;
    
    const item = await Inventory.findOne({ id });
    if (!item) return res.status(404).send('Not Found');

    const result = { ...item._doc };
    if (hasPhoto === 'on' || hasPhoto === 'true') {
      result.photo_url = item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : 'No photo';
    }
    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

app.get('/search', searchHandler);
app.post('/search', searchHandler);

app.get('/RegisterForm.html', (req, res) => res.sendFile(path.join(__dirname, 'RegisterForm.html')));
app.get('/SearchForm.html', (req, res) => res.sendFile(path.join(__dirname, 'SearchForm.html')));

app.use((req, res) => res.status(405).send('Method Not Allowed'));

app.listen(options.port, options.host, () => {
  console.log(`Server running at http://${options.host}:${options.port}`);
  console.log(`Swagger docs at http://${options.host}:${options.port}/api-docs`);
});
ss