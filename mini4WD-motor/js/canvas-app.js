// 全局状态
const state = {
    motors: [],
    filteredMotors: [],
    hoveredMotorId: null,
    axisFlipped: false,
    filters: {
        category: 'all',
        shaft: 'all',
        allowed: 'all'
    },
    canvas: null,
    ctx: null,
    scale: 1,
    offsetX: 0,
    offsetY: 0
};

// 初始化应用
function initApp() {
    try {
        console.log('应用初始化开始...');
        
        // 加载数据
        loadMotorsData();
        console.log('数据加载完成');
        
        // 初始化Canvas
        initCanvas();
        console.log('Canvas初始化完成');
        
        // 初始化事件监听
        setupEventListeners();
        console.log('事件监听设置完成');
        
        // 渲染
        render();
        console.log('应用初始化成功！');
    } catch (error) {
        console.error('初始化失败:', error);
        console.error('错误堆栈:', error.stack);
    }
}

// 加载马达数据
function loadMotorsData() {
    if (typeof MOTORS_DATA === 'undefined') {
        throw new Error('马达数据未加载');
    }
    
    console.log('马达数据加载成功，数据条数:', MOTORS_DATA.length);
    
    // 过滤掉旧代屏蔽的马达
    state.motors = MOTORS_DATA.filter(motor => motor.status === 'Normal');
    state.filteredMotors = [...state.motors];
    console.log('过滤后的马达数:', state.motors.length);
}

// 初始化Canvas
function initCanvas() {
    state.canvas = document.getElementById('motorChart');
    state.ctx = state.canvas.getContext('2d');
    
    // 设置Canvas大小
    const container = state.canvas.parentElement;
    state.canvas.width = container.clientWidth;
    state.canvas.height = container.clientHeight;
    
    // 监听窗口大小变化
    window.addEventListener('resize', () => {
        state.canvas.width = container.clientWidth;
        state.canvas.height = container.clientHeight;
        render();
    });
}

// 设置事件监听
function setupEventListeners() {
    // 筛选按钮
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', handleFilterClick);
    });
    
    // 翻转轴按钮
    document.getElementById('flipAxisBtn').addEventListener('click', handleFlipAxis);
    
    // 列表项悬浮
    document.getElementById('motorList').addEventListener('mouseover', handleMotorListHover);
    document.getElementById('motorList').addEventListener('mouseout', handleMotorListOut);
    
    // Canvas事件
    state.canvas.addEventListener('mousemove', handleCanvasMouseMove);
    state.canvas.addEventListener('mouseout', handleCanvasMouseOut);
    state.canvas.addEventListener('wheel', handleCanvasWheel, { passive: false });
    state.canvas.addEventListener('mousedown', handleCanvasMouseDown);
    state.canvas.addEventListener('mousemove', handleCanvasDrag);
    state.canvas.addEventListener('mouseup', handleCanvasMouseUp);
}

let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;

function handleCanvasMouseDown(e) {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
}

function handleCanvasDrag(e) {
    if (!isDragging) return;
    
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    
    state.offsetX += dx;
    state.offsetY += dy;
    
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    
    render();
}

function handleCanvasMouseUp() {
    isDragging = false;
}

function handleCanvasWheel(e) {
    e.preventDefault();
    
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    state.scale *= delta;
    state.scale = Math.max(0.5, Math.min(5, state.scale));
    
    render();
}

// 处理筛选按钮点击
function handleFilterClick(e) {
    const filterType = e.target.dataset.filter;
    const filterValue = e.target.dataset.value;
    
    // 更新按钮状态
    document.querySelectorAll(`[data-filter="${filterType}"]`).forEach(btn => {
        btn.classList.remove('active');
    });
    e.target.classList.add('active');
    
    // 更新筛选条件
    state.filters[filterType] = filterValue;
    
    // 应用筛选
    applyFilters();
    
    // 重新渲染
    renderMotorList();
    render();
}

// 应用筛选
function applyFilters() {
    state.filteredMotors = state.motors.filter(motor => {
        const categoryMatch = state.filters.category === 'all' || motor.category === state.filters.category;
        const shaftMatch = state.filters.shaft === 'all' || motor.shaftType === state.filters.shaft;
        const allowedMatch = state.filters.allowed === 'all' || motor.allowed === state.filters.allowed;
        
        return categoryMatch && shaftMatch && allowedMatch;
    });
}

// 处理翻转轴
function handleFlipAxis() {
    state.axisFlipped = !state.axisFlipped;
    render();
}

// 处理列表项悬浮
function handleMotorListHover(e) {
    const motorItem = e.target.closest('.motor-item');
    if (motorItem) {
        const motorId = motorItem.dataset.motorId;
        state.hoveredMotorId = motorId;
        render();
    }
}

// 处理列表项离开
function handleMotorListOut() {
    state.hoveredMotorId = null;
    render();
}

// 处理Canvas鼠标移动
function handleCanvasMouseMove(e) {
    const rect = state.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    // 检查是否悬停在某个马达上
    let hoveredMotor = null;
    for (const motor of state.filteredMotors) {
        if (isPointInMotor(x, y, motor)) {
            hoveredMotor = motor;
            break;
        }
    }
    
    if (hoveredMotor) {
        state.hoveredMotorId = hoveredMotor.id;
        showTooltip(e, hoveredMotor);
        state.canvas.style.cursor = 'pointer';
    } else {
        state.hoveredMotorId = null;
        hideTooltip();
        state.canvas.style.cursor = 'default';
    }
    
    render();
}

function handleCanvasMouseOut() {
    state.hoveredMotorId = null;
    hideTooltip();
    render();
}

// 检查点是否在马达矩形内
function isPointInMotor(x, y, motor) {
    const [x1, y1, x2, y2] = getMotorScreenCoords(motor);
    return x >= x1 && x <= x2 && y >= y1 && y <= y2;
}

// 获取全局坐标范围（基于所有马达，不受筛选影响）
function getGlobalCoordRange() {
    let globalMinX = Infinity, globalMaxX = -Infinity;
    let globalMinY = Infinity, globalMaxY = -Infinity;
    
    // 使用所有马达计算范围，确保坐标稳定
    for (const m of state.motors) {
        const val1 = state.axisFlipped ? m.minTorque : m.minRpm;
        const val2 = state.axisFlipped ? m.maxTorque : m.maxRpm;
        const val3 = state.axisFlipped ? m.minRpm : m.minTorque;
        const val4 = state.axisFlipped ? m.maxRpm : m.maxTorque;
        
        globalMinX = Math.min(globalMinX, val1);
        globalMaxX = Math.max(globalMaxX, val2);
        globalMinY = Math.min(globalMinY, val3);
        globalMaxY = Math.max(globalMaxY, val4);
    }
    
    return {
        minX: globalMinX,
        maxX: globalMaxX,
        minY: globalMinY,
        maxY: globalMaxY,
        rangeX: globalMaxX - globalMinX || 1,
        rangeY: globalMaxY - globalMinY || 1
    };
}

// 获取马达在屏幕上的坐标
function getMotorScreenCoords(motor) {
    const padding = 60;
    const width = state.canvas.width - padding * 2;
    const height = state.canvas.height - padding * 2;
    const minRectSize = 8; // 最小矩形大小
    
    let minVal, maxVal, minVal2, maxVal2;
    
    if (state.axisFlipped) {
        minVal = motor.minTorque;
        maxVal = motor.maxTorque;
        minVal2 = motor.minRpm;
        maxVal2 = motor.maxRpm;
    } else {
        minVal = motor.minRpm;
        maxVal = motor.maxRpm;
        minVal2 = motor.minTorque;
        maxVal2 = motor.maxTorque;
    }
    
    // 获取全局坐标范围
    const range = getGlobalCoordRange();
    
    let x1 = padding + ((minVal - range.minX) / range.rangeX) * width * state.scale + state.offsetX;
    let y1 = padding + height - ((maxVal2 - range.minY) / range.rangeY) * height * state.scale + state.offsetY;
    let x2 = padding + ((maxVal - range.minX) / range.rangeX) * width * state.scale + state.offsetX;
    let y2 = padding + height - ((minVal2 - range.minY) / range.rangeY) * height * state.scale + state.offsetY;
    
    // 确保矩形有最小大小
    const rectWidth = Math.abs(x2 - x1);
    const rectHeight = Math.abs(y1 - y2);
    
    if (rectWidth < minRectSize) {
        const centerX = (x1 + x2) / 2;
        x1 = centerX - minRectSize / 2;
        x2 = centerX + minRectSize / 2;
    }
    
    if (rectHeight < minRectSize) {
        const centerY = (y1 + y2) / 2;
        y1 = centerY - minRectSize / 2;
        y2 = centerY + minRectSize / 2;
    }
    
    return [x1, y1, x2, y2];
}

// 显示悬浮卡片
function showTooltip(e, motor) {
    const tooltipCard = document.getElementById('tooltipCard');
    
    const statusClass = motor.allowed === 'Y' ? 'allowed' : 'forbidden';
    const statusText = motor.allowed === 'Y' ? '✓ 合规' : '✗ 禁用';
    
    // 计算推荐标签
    const tags = [];
    const avgRpm = (motor.minRpm + motor.maxRpm) / 2;
    const avgTorque = (motor.minTorque + motor.maxTorque) / 2;
    
    if (avgRpm > 20000) tags.push('超高速');
    else if (avgRpm > 17000) tags.push('高速');
    else if (avgRpm > 14000) tags.push('中速');
    else tags.push('低速');
    
    if (avgTorque > 1.8) tags.push('高扭矩');
    else if (avgTorque > 1.5) tags.push('中扭矩');
    else tags.push('低扭矩');
    
    if (motor.category === 'Ultra') tags.push('竞技级');
    else if (motor.category === 'Dash') tags.push('高性能');
    
    const tagsHtml = tags.map(tag => `<span class="tooltip-tag">${tag}</span>`).join('');
    
    tooltipCard.innerHTML = `
        <div class="tooltip-title">${motor.name}</div>
        <div class="tooltip-row">
            <span class="tooltip-label">分类</span>
            <span class="tooltip-value">${getCategoryName(motor.category)}</span>
        </div>
        <div class="tooltip-row">
            <span class="tooltip-label">轴类型</span>
            <span class="tooltip-value">${motor.shaftType === 'Single' ? '单头' : '双头'}</span>
        </div>
        <div class="tooltip-row">
            <span class="tooltip-label">转速范围</span>
            <span class="tooltip-value">${motor.minRpm.toLocaleString()} - ${motor.maxRpm.toLocaleString()} RPM</span>
        </div>
        <div class="tooltip-row">
            <span class="tooltip-label">扭矩范围</span>
            <span class="tooltip-value">${motor.minTorque} - ${motor.maxTorque} mN·m</span>
        </div>
        <div class="tooltip-row">
            <span class="tooltip-label">电流范围</span>
            <span class="tooltip-value">${motor.minCurrent} - ${motor.maxCurrent} A</span>
        </div>
        <div class="tooltip-row">
            <span class="tooltip-label">特性</span>
            <span class="tooltip-value">${motor.feature}</span>
        </div>
        <div style="margin-top: 8px;">
            <span class="tooltip-status ${statusClass}">${statusText}</span>
        </div>
        <div class="tooltip-tags">${tagsHtml}</div>
    `;
    
    tooltipCard.style.left = (e.clientX + 10) + 'px';
    tooltipCard.style.top = (e.clientY + 10) + 'px';
    tooltipCard.classList.add('visible');
}

// 隐藏悬浮卡片
function hideTooltip() {
    document.getElementById('tooltipCard').classList.remove('visible');
}

// 获取分类名称
function getCategoryName(category) {
    const names = {
        'Stock': '娱乐',
        'Tuned': '进阶',
        'Dash': '高性能',
        'Ultra': '高阶'
    };
    return names[category] || category;
}

// 渲染马达列表
function renderMotorList() {
    const motorList = document.getElementById('motorList');
    motorList.innerHTML = '';
    
    state.filteredMotors.forEach(motor => {
        const item = document.createElement('div');
        item.className = 'motor-item';
        item.dataset.motorId = motor.id;
        
        const colorIndicator = `<span class="color-indicator" style="background-color: ${motor.coverColor}; border: 1px solid #999;"></span>`;
        
        item.innerHTML = `
            <div class="motor-item-name">${colorIndicator}${motor.name}</div>
            <div class="motor-item-info">
                ${motor.shaftType === 'Single' ? '单头' : '双头'} · ${getCategoryName(motor.category)}
            </div>
            <div class="motor-item-info">
                RPM: ${motor.minRpm.toLocaleString()}-${motor.maxRpm.toLocaleString()}
            </div>
            <div class="motor-item-info">
                扭矩: ${motor.minTorque}-${motor.maxTorque} mN·m
            </div>
        `;
        
        motorList.appendChild(item);
    });
}

// 渲染Canvas
function render() {
    const ctx = state.ctx;
    const canvas = state.canvas;
    
    // 清空Canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // 绘制网格和轴
    drawGrid();
    
    // 绘制马达矩形
    for (const motor of state.filteredMotors) {
        drawMotor(motor);
    }
    
    // 更新列表
    renderMotorList();
}

// 计算合适的刻度间隔
function getTickInterval(range, isTorque) {
    // 对于扭矩，使用0.1的倍数；对于RPM，使用2000的倍数
    const baseInterval = isTorque ? 0.1 : 2000;
    
    // 计算需要多少个刻度来覆盖范围
    let interval = baseInterval;
    let tickCount = range / interval;
    
    // 如果刻度太多（>20个），增加间隔
    while (tickCount > 20) {
        interval *= 2;
        tickCount = range / interval;
    }
    
    // 如果刻度太少（<3个），减少间隔
    while (tickCount < 3 && interval > baseInterval) {
        interval /= 2;
        tickCount = range / interval;
    }
    
    return interval;
}

// 获取刻度起始值
function getTickStart(min, interval) {
    return Math.ceil(min / interval) * interval;
}

// 绘制网格
function drawGrid() {
    const ctx = state.ctx;
    const padding = 60;
    const width = state.canvas.width - padding * 2;
    const height = state.canvas.height - padding * 2;
    
    // 获取全局坐标范围
    const globalRange = getGlobalCoordRange();
    
    // 计算当前可见区域对应的坐标范围（考虑缩放和平移）
    const visibleMinX = globalRange.minX + (globalRange.rangeX * (-state.offsetX / (width * state.scale)));
    const visibleMaxX = visibleMinX + (globalRange.rangeX / state.scale);
    const visibleMaxY = globalRange.maxY - (globalRange.rangeY * (-state.offsetY / (height * state.scale)));
    const visibleMinY = visibleMaxY - (globalRange.rangeY / state.scale);
    
    const visibleRangeX = visibleMaxX - visibleMinX;
    const visibleRangeY = visibleMaxY - visibleMinY;
    
    // 计算合适的刻度间隔
    const xIsTorque = state.axisFlipped ? true : false;
    const yIsTorque = state.axisFlipped ? false : true;
    const xInterval = getTickInterval(visibleRangeX, xIsTorque);
    const yInterval = getTickInterval(visibleRangeY, yIsTorque);
    
    // 获取刻度起始值
    const xStart = getTickStart(visibleMinX, xInterval);
    const yStart = getTickStart(visibleMinY, yInterval);
    
    // 绘制轴
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padding, padding);
    ctx.lineTo(padding, padding + height);
    ctx.lineTo(padding + width, padding + height);
    ctx.stroke();
    
    // 绘制网格线和坐标标记
    ctx.strokeStyle = '#f0f0f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#666';
    ctx.font = '10px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    
    // 绘制X轴刻度
    for (let xValue = xStart; xValue <= visibleMaxX; xValue += xInterval) {
        const xPos = padding + ((xValue - visibleMinX) / visibleRangeX) * width;
        
        // 绘制竖网格线
        ctx.beginPath();
        ctx.moveTo(xPos, padding + height);
        ctx.lineTo(xPos, padding);
        ctx.stroke();
        
        // 绘制X轴标记
        const xLabel = xIsTorque ? xValue.toFixed(1) : Math.round(xValue).toString();
        ctx.fillText(xLabel, xPos, padding + height + 5);
    }
    
    // 绘制Y轴刻度
    for (let yValue = yStart; yValue <= visibleMaxY; yValue += yInterval) {
        const yPos = padding + height - ((yValue - visibleMinY) / visibleRangeY) * height;
        
        // 绘制横网格线
        ctx.beginPath();
        ctx.moveTo(padding, yPos);
        ctx.lineTo(padding + width, yPos);
        ctx.stroke();
        
        // 绘制Y轴标记
        const yLabel = yIsTorque ? yValue.toFixed(1) : Math.round(yValue).toString();
        ctx.textAlign = 'right';
        ctx.fillText(yLabel, padding - 5, yPos - 5);
        ctx.textAlign = 'center';
    }
    
    // 绘制轴标签
    ctx.fillStyle = '#333';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(state.axisFlipped ? '扭矩 (mN·m)' : '转速 (RPM)', padding + width / 2, state.canvas.height - 10);
    
    ctx.save();
    ctx.translate(15, padding + height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(state.axisFlipped ? '转速 (RPM)' : '扭矩 (mN·m)', 0, 0);
    ctx.restore();
}

// 绘制马达矩形
function drawMotor(motor) {
    const [x1, y1, x2, y2] = getMotorScreenCoords(motor);
    const ctx = state.ctx;
    
    // 绘制矩形
    ctx.fillStyle = motor.coverColor + (state.hoveredMotorId === motor.id ? 'ff' : '99');
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    
    // 绘制边框
    ctx.strokeStyle = state.hoveredMotorId === motor.id ? '#1890ff' : '#333';
    ctx.lineWidth = state.hoveredMotorId === motor.id ? 2 : 1;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    
    // 绘制文字
    if (x2 - x1 > 30 && y2 - y1 > 20) {
        ctx.fillStyle = '#333';
        ctx.font = 'bold 11px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(motor.name, (x1 + x2) / 2, (y1 + y2) / 2);
    }
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', initApp);